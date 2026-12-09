"""Customer catalog and manual order intake, isolated from experiment sessions."""
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import sqlite3
import unicodedata
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from src.business import product_group

router = APIRouter(prefix="/api/shop")
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
SKU = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9_-]{1,40}$")]


class Product(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Text
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    price: int = Field(strict=True, gt=0, le=100000000)
    stock: int = Field(strict=True, ge=0, le=100000)
    active: bool
    expected_stock: int | None = Field(default=None, ge=0)
    image: str = Field(default="", max_length=500, pattern=r"^(https://[^\s]+)?$")


class OrderLine(BaseModel):
    item_id: SKU
    price: int = Field(strict=True, gt=0, le=100000000)
    quantity: int = Field(strict=True, ge=1, le=20)


class Order(BaseModel):
    key: UUID
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    phone: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\+?[0-9]{9,15}$")]
    items: list[OrderLine] = Field(min_length=1, max_length=20)


class Decision(BaseModel):
    status: Literal["confirmed", "cancelled"]


def search_key(text):
    return "".join(
        c for c in unicodedata.normalize("NFD", text.casefold()).replace("đ", "d")
        if not unicodedata.combining(c)
    )


class LiveShop:
    def __init__(self, lab):
        location = os.getenv("DAD_SHOP_DB", "").strip()
        self.admin = os.getenv("DAD_SHOP_ADMIN_TOKEN", "").strip()
        if bool(location) != bool(self.admin) or (self.admin and len(self.admin) < 32):
            raise RuntimeError("DAD_SHOP_DB and a DAD_SHOP_ADMIN_TOKEN of at least 32 characters are required together")
        self.path = Path(location) if location else None
        self.reference = [] if self.path else [
            {"item_id": item["item_id"], "title": item["title"], "category": product_group(item["title"]),
             "image": lab.product_photos.get(item["item_id"]) or ""}
            for item in lab.catalog
        ]
        if not self.path:
            return
        if not self.path.is_absolute() or not self.path.parent.is_dir():
            raise RuntimeError("DAD_SHOP_DB must point to a file in an existing persistent directory")
        with self.db() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS products(
                    item_id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
                    price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL CHECK(stock>=0),
                    active INTEGER NOT NULL CHECK(active IN (0,1)), image TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS shop_orders(
                    id TEXT PRIMARY KEY, request_key TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL,
                    name TEXT NOT NULL, phone TEXT NOT NULL, total INTEGER NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('pending','confirmed','cancelled')),
                    created TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS shop_orders_phone ON shop_orders(phone,status);
                CREATE TABLE IF NOT EXISTS shop_lines(
                    order_id TEXT REFERENCES shop_orders(id), item_id TEXT REFERENCES products(item_id),
                    title TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL,
                    PRIMARY KEY(order_id,item_id)
                );
            """)
        self.path.chmod(0o600)

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def products(self, all_products=False):
        if self.path is None:
            return self.reference
        sql = "SELECT * FROM products" if all_products else "SELECT * FROM products WHERE active=1"
        with self.db() as db:
            return [dict(p) for p in db.execute(sql + " ORDER BY title COLLATE NOCASE,item_id")]

    def authorize(self, authorization):
        if self.path is None:
            raise HTTPException(503, "Cửa hàng chưa cấu hình nhận đơn.")
        if authorization is None or not hmac.compare_digest(
            authorization.encode(), f"Bearer {self.admin}".encode()
        ):
            raise HTTPException(401, "Mã quản lý không hợp lệ.")

    def submit(self, order):
        if self.path is None:
            raise HTTPException(503, "Cửa hàng hiện chỉ cho xem sản phẩm.")
        if len({line.item_id for line in order.items}) != len(order.items):
            raise HTTPException(422, "Mỗi mã sản phẩm chỉ được xuất hiện một lần.")
        fingerprint = hashlib.sha256(json.dumps(order.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            previous = db.execute("SELECT * FROM shop_orders WHERE request_key=?", (str(order.key),)).fetchone()
            if previous:
                if previous["fingerprint"] != fingerprint:
                    raise HTTPException(409, "Yêu cầu cũ có nội dung khác. Hãy tải lại giỏ hàng.")
                return {key: previous[key] for key in ("id", "total", "status")}
            pending = db.execute(
                "SELECT count(*) FROM shop_orders WHERE phone=? AND status='pending'", (order.phone,)
            ).fetchone()[0]
            if pending >= 3:
                raise HTTPException(429, "Số điện thoại này đang có 3 đơn chờ xác nhận.")
            order_id = "DAD-" + uuid4().hex[:16].upper()
            total, lines = 0, []
            for line in order.items:
                product = db.execute("SELECT * FROM products WHERE item_id=?", (line.item_id,)).fetchone()
                if not product or not product["active"] or product["stock"] < line.quantity:
                    raise HTTPException(409, f"Mã {line.item_id} không còn đủ hàng. Hãy cập nhật giỏ.")
                if product["price"] != line.price:
                    raise HTTPException(409, f"Giá mã {line.item_id} vừa thay đổi. Hãy cập nhật giỏ.")
                total += line.quantity * product["price"]
                lines.append((order_id, line.item_id, product["title"], product["price"], line.quantity))
                db.execute("UPDATE products SET stock=stock-? WHERE item_id=?", (line.quantity, line.item_id))
            db.execute("INSERT INTO shop_orders VALUES (?,?,?,?,?,?,?,?)", (
                order_id, str(order.key), fingerprint, order.name, order.phone, total, "pending",
                datetime.now(timezone.utc).isoformat(),
            ))
            db.executemany("INSERT INTO shop_lines VALUES (?,?,?,?,?)", lines)
            return {"id": order_id, "total": total, "status": "pending"}

    def decide(self, order_id, status):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            order = db.execute("SELECT status FROM shop_orders WHERE id=?", (order_id,)).fetchone()
            if order is None:
                raise HTTPException(404, "Không tìm thấy đơn.")
            if order["status"] == status:
                return {"status": status}
            if order["status"] != "pending":
                raise HTTPException(409, "Đơn đã được xử lý.")
            if status == "cancelled":
                for line in db.execute("SELECT item_id,quantity FROM shop_lines WHERE order_id=?", (order_id,)):
                    db.execute("UPDATE products SET stock=stock+? WHERE item_id=?", (line["quantity"], line["item_id"]))
            db.execute("UPDATE shop_orders SET status=? WHERE id=?", (status, order_id))
        return {"status": status}


def shop(request):
    return request.app.state.live_shop


@router.get("/products")
def products(request: Request, q: str = Query("", max_length=100), category: str = Query("", max_length=60),
             related: SKU | Literal[""] = "", offset: int = Query(0, ge=0, le=100000)):
    store = shop(request)
    catalog = store.products()
    categories = sorted({p["category"] for p in catalog})
    search = search_key(q).split()
    reference_queries = {
        "son": ("lipstick", "lip gloss", "lip tint"),
        "kem duong": ("moistur", "cream"),
        "kem chong nang": ("sunscreen", "spf"),
        "dau goi": ("shampoo",),
        "sua rua mat": ("cleanser", "face wash"),
    }
    translations = reference_queries.get(" ".join(search), ()) if store.path is None else ()
    candidates = [
        p for p in catalog if not category or p["category"] == category

    ]
    if search:
        matches = []
        for p in candidates:
            key = search_key(f'{p["title"]} {p["category"]} {p["item_id"]}')
            direct = (
                set(search).issubset(re.findall(r"\w+", key))
                if translations else all(token in key for token in search)
            )
            if direct or any(term in key for term in translations):
                matches.append(p)
        candidates = matches
    if related:
        seed = next((p for p in catalog if p["item_id"] == related), None)
        if seed is None:
            raise HTTPException(404, "Sản phẩm quan tâm không còn trong danh mục.")
        seed_tokens = set(search_key(seed["title"]).split())
        candidates = [p for p in candidates if p["item_id"] != related and p["category"] == seed["category"]]
        candidates.sort(key=lambda p: (-len(seed_tokens.intersection(search_key(p["title"]).split())), p["item_id"]))
    elif store.path is None and not search and not category:
        candidates.sort(key=lambda p: (
            not p["image"].startswith("/static/products/"), p["category"] == "Chưa phân nhóm", p["item_id"],
        ))
    return {"items": candidates[offset:offset + 24], "total": len(candidates), "categories": categories,
            "ordering": store.path is not None, "related": related}


@router.post("/orders", status_code=201)
def submit(request: Request, order: Order):
    return shop(request).submit(order)


@router.get("/manage")
def manage(request: Request, authorization: str | None = Header(None), offset: int = Query(0, ge=0)):
    store = shop(request)
    store.authorize(authorization)
    with store.db() as db:
        orders = [dict(row) for row in db.execute("""
            SELECT id,name,phone,total,status,created FROM shop_orders
            ORDER BY (status='pending') DESC,created DESC,id DESC LIMIT 51 OFFSET ?
        """, (offset,))]
        more = len(orders) > 50
        orders = orders[:50]
        for order in orders:
            order["items"] = [dict(row) for row in db.execute(
                "SELECT item_id,title,price,quantity FROM shop_lines WHERE order_id=?", (order["id"],)
            )]
        return {"orders": orders, "more": more, "products": store.products(all_products=True) if offset == 0 else []}


@router.put("/manage/products/{item_id}")
def save_product(request: Request, item_id: SKU, product: Product, authorization: str | None = Header(None)):
    store = shop(request)
    store.authorize(authorization)
    with store.db() as db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT stock FROM products WHERE item_id=?", (item_id,)).fetchone()
        if (current["stock"] if current else None) != product.expected_stock:
            raise HTTPException(409, "Tồn kho đã thay đổi. Hãy mở lại sản phẩm trước khi lưu.")
        db.execute("""
            INSERT INTO products VALUES (?,?,?,?,?,?,?) ON CONFLICT(item_id) DO UPDATE SET
            title=excluded.title,category=excluded.category,price=excluded.price,
            stock=excluded.stock,active=excluded.active,image=excluded.image
        """, (item_id, product.title, product.category, product.price, product.stock, product.active, product.image))
    return {"item_id": item_id}


@router.patch("/manage/orders/{order_id}")
def decide(request: Request, order_id: str, decision: Decision, authorization: str | None = Header(None)):
    store = shop(request)
    store.authorize(authorization)
    return store.decide(order_id, decision.status)
