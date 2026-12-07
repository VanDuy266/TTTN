"""Exercise the compact research workspace on desktop and mobile."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = os.getenv('BASE_URL', 'http://127.0.0.1:8000')

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
        page = browser.new_page(viewport={'width':1440,'height':1000})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE, wait_until='networkidle')
        expect(page.locator('#landing-title')).to_be_visible()
        expect(page.locator('#lab-workspace')).to_be_hidden()
        expect(page.locator('.landing-brand img')).to_be_visible()
        page.locator('.landing [data-theme-toggle]').click()
        expect(page.locator('html')).to_have_attribute('data-theme', 'dark')
        assert page.locator('.landing-products img').evaluate_all('imgs => imgs.length === 3 && imgs.every(img => img.complete && img.naturalWidth > 0)')
        page.locator('.landing-nav a[href="#intro-models"]').click()
        expect(page.locator('#intro-models-title')).to_be_in_viewport()
        page.locator('.landing-card a[href="#method/h2"]').click()
        expect(page.locator('#direction-h2 details.compact-definition')).to_have_attribute('open', '')
        expect(page.locator('.topbar [data-theme-toggle]')).to_have_attribute('aria-pressed', 'true')
        page.locator('.topbar [data-theme-toggle]').click()
        expect(page.locator('html')).to_have_attribute('data-theme', 'light')
        page.locator('.intro-return').click()
        expect(page.locator('#landing-title')).to_be_focused()
        page.locator('.landing-hero a[href="#experiment"]').click()
        expect(page.locator('[data-group=h1]')).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('#manual-case')).not_to_have_attribute('open', '')
        expect(page.locator('#direction-preview')).to_contain_text('0/646 tìm trúng')
        expect(page.locator('[data-example=hit]')).to_have_count(0)
        page.locator('[data-group=h3]').click()
        expect(page.locator('#direction-preview')).to_contain_text('22/646 tìm trúng')
        page.locator('[data-example=hit]').click()
        expect(page.locator('#ranking-h3 .hit-badge')).to_have_text('Tìm trúng trong 10 kết quả')
        page.locator('[data-example=miss]').click()
        expect(page.locator('#ranking-h3 .hit-badge')).to_have_text('Chưa tìm trúng')
        page.locator('#manual-case > summary').click()
        page.wait_for_function('document.querySelector("#profile-select")?.value?.startsWith("KH-")')
        assert page.locator('.advanced-controls').get_attribute('open') is None
        for group, count in [('h1',4),('h2',3),('h3',4),('all',7)]:
            page.locator(f'[data-group={group}]').click()
            page.locator('#run-button').click()
            page.wait_for_function(f'document.querySelectorAll(".model-card").length === {count}')
            assert page.locator('.compact-target').is_visible()
            expect(page.locator('.compact-target .product-photo')).to_be_visible()
            expect(page.locator('[aria-labelledby="case-summary-title"] tbody tr')).to_have_count(count)
            assert page.locator('.model-card > .ranking-list').first.locator('li').count() == 5
            page.locator('.ranking-more summary').first.click()
            assert page.locator('.ranking-more').first.locator('li').count() == 5
        page.locator('#direction-cohort summary').click()
        expect(page.locator('.direction-profile-table')).to_be_visible()
        page.locator('#direction-protocol').select_option('sampled100')
        expect(page.locator('.direction-profile-table')).to_be_visible()
        expect(page.locator('#experiment-protocol')).to_have_value('sampled100')
        page.locator('[data-direction-profile]').first.click()
        expect(page.locator('.model-card')).to_have_count(7)
        page.locator('.ranking-link').first.click()
        expect(page.locator('.model-card').first).to_be_focused()
        with page.expect_download() as download:
            page.locator('[data-action=case-csv]').click()
        assert download.value.suggested_filename.endswith('.csv')
        page.locator('#profile-search').fill('KH-0020')
        page.wait_for_function('document.querySelector("#profile-select").value === "KH-0020"')
        assert page.locator('.model-card').count() == 0
        page.locator('#run-button').click()
        page.locator('.model-card').first.wait_for()
        page.screenshot(path=str(ROOT/'docs/screenshots/research-web-case.png'))
        for route, selector in [('results','#metrics-body table'),('discussion','#discussion-evidence .research-score-tiles'),('method','.model-definition')]:
            page.locator(f'a[data-nav={route}]').click()
            page.locator(selector).first.wait_for()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if route == 'results':
                for key in ['recall10', 'coverage10', 'ndcg10']:
                    page.locator('#metrics-order').select_option(key)
                    expect(page.locator('#ordered-metrics tbody tr').first).to_have_class('best')
        page.locator('a[data-nav=store]').click()
        expect(page.locator('.store-products article')).to_have_count(9)
        expect(page.locator('.store-product-image img').first).to_be_visible()
        page.locator('[data-store-category="Chăm sóc móng"]').click()
        expect(page.locator('.store-product-category').first).to_have_text('Chăm sóc móng')
        page.locator('.store-product-image').first.click()
        expect(page.locator('.store-product-dialog')).to_be_visible()
        page.locator('[data-dialog-add]').click()
        expect(page.locator('#store-cart-link')).to_have_text('Giỏ hàng (1)')
        page.locator('#store-checkout').click()
        expect(page.locator('#store-order')).to_contain_text('Đã tạo đơn thử')
        page.locator('#store-order-link').click()
        expect(page.locator('#store-ops-title')).to_be_focused()

        mobile = browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
        mobile.on('pageerror', lambda e: errors.append(str(e)))
        mobile.goto(BASE, wait_until='networkidle')
        expect(mobile.locator('#landing-title')).to_be_visible()
        assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth')
        expect(mobile.locator('#intro-team li')).to_have_text(['Duy', 'Ân', 'Đạt'])
        mobile.locator('.landing-enter').click()
        mobile.locator('[data-group=h3]').click()
        mobile.locator('[data-example=hit]').click()
        mobile.locator('.model-card').first.wait_for()
        assert mobile.evaluate('document.documentElement.scrollWidth <= innerWidth')
        mobile.screenshot(path=str(ROOT/'docs/screenshots/research-web-mobile.png'))
        expect(mobile.locator('.lab-mobile-logo')).to_be_visible()
        mobile.get_by_role('link', name='Về trang giới thiệu').click()
        expect(mobile.locator('#landing-title')).to_be_focused()
        assert not errors, errors
        browser.close()
        print('PASS: H1/H2/H3/all, direct comparison, expanded rankings, CSV, stale result invalidation, research pages, product photos, demo checkout and mobile navigation; no JavaScript errors.')

if __name__ == '__main__':
    main()
