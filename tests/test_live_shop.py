import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app import app


class LiveShopTests(unittest.TestCase):
    def test_reference_mode_exposes_search_but_no_orders(self):
        with patch.dict(os.environ, {"DAD_SHOP_DB": "", "DAD_SHOP_ADMIN_TOKEN": ""}), TestClient(app) as client:
            response = client.get("/api/shop/products", params={"q": "mascara"})
            data = response.json()
            self.assertFalse(data["ordering"])
            self.assertGreater(data["total"], 0)
            self.assertNotIn("price", data["items"][0])
            seed = data["items"][0]["item_id"]
            related = client.get("/api/shop/products", params={"related": seed}).json()
            self.assertNotIn(seed, {p["item_id"] for p in related["items"]})
            self.assertEqual(client.post("/api/shop/orders", json={
                "key": str(uuid4()), "name": "Khách thử", "phone": "0912345678",
                "items": [{"item_id": seed, "price": 1, "quantity": 1}],
            }).status_code, 503)

    def test_order_and_stock_are_durable_and_owner_controls_confirmation(self):
        with TemporaryDirectory() as directory, patch.dict(os.environ, {
            "DAD_SHOP_DB": str(Path(directory) / "orders.sqlite"),
            "DAD_SHOP_ADMIN_TOKEN": "test-" + "x" * 40,
        }):
            auth = {"Authorization": "Bearer " + os.environ["DAD_SHOP_ADMIN_TOKEN"]}
            product = {"title": "Son thử", "category": "Trang điểm", "price": 99000, "stock": 1, "active": True}
            order = {
                "key": str(uuid4()), "name": "Khách thử", "phone": "0912345678",
                "items": [{"item_id": "SON01", "price": 99000, "quantity": 1}],
            }
            with TestClient(app) as client:
                self.assertEqual(client.get("/api/shop/manage").status_code, 401)
                self.assertEqual(client.put("/api/shop/manage/products/SON01", json=product).status_code, 401)
                self.assertEqual(client.put("/api/shop/manage/products/SON01", json=product, headers=auth).status_code, 200)
                self.assertEqual(client.get("/api/shop/products", params={"q": "son thu"}).json()["total"], 1)
                invalid = dict(order, items=[order["items"][0], {"item_id": "UNKNOWN", "price": 99000, "quantity": 1}])
                self.assertEqual(client.post("/api/shop/orders", json=invalid).status_code, 409)
                self.assertEqual(client.get("/api/shop/products").json()["items"][0]["stock"], 1)
                response = client.post("/api/shop/orders", json=order)
                self.assertEqual(response.status_code, 201)
                saved = response.json()
                self.assertEqual(saved["status"], "pending")
                self.assertNotIn("phone", saved)
                self.assertEqual(client.post("/api/shop/orders", json=order).json(), saved)
                self.assertEqual(client.post("/api/shop/orders", json=dict(order, key=str(uuid4()))).status_code, 409)
                self.assertEqual(client.get("/api/shop/products").json()["items"][0]["stock"], 0)
                self.assertEqual(client.put(
                    "/api/shop/manage/products/SON01", json=dict(product, expected_stock=1), headers=auth,
                ).status_code, 409)
            with TestClient(app) as client:
                orders = client.get("/api/shop/manage", headers=auth).json()["orders"]
                self.assertEqual([o["id"] for o in orders], [saved["id"]])
                endpoint = f'/api/shop/manage/orders/{saved["id"]}'
                self.assertEqual(client.patch(endpoint, json={"status": "cancelled"}).status_code, 401)
                for _ in range(2):
                    self.assertEqual(client.patch(endpoint, json={"status": "cancelled"}, headers=auth).status_code, 200)
                self.assertEqual(client.get("/api/shop/products").json()["items"][0]["stock"], 1)
                next_order = client.post("/api/shop/orders", json=dict(order, key=str(uuid4()))).json()
                self.assertEqual(client.patch(
                    f'/api/shop/manage/orders/{next_order["id"]}', json={"status": "confirmed"}, headers=auth,
                ).status_code, 200)
                self.assertEqual(client.get("/api/shop/products").json()["items"][0]["stock"], 0)
