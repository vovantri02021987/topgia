"""Kiểm thử toàn luồng trên trình duyệt. Cần: DB sạch đã migrate + db:admin (ADMIN_CODE=QT01, ADMIN_PASSWORD=E2E_PASSWORD), web chạy ở BASE."""
import os, re, sys, json, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE", "http://localhost:3100")
FIRST = os.environ["E2E_PASSWORD"]
NEW = FIRST + "-x1"
SHOTS = os.environ.get("SHOTS", "/tmp/e2e")
os.makedirs(SHOTS, exist_ok=True)
errors = []

def page_for(b, **kw):
    ctx = b.new_context(locale="vi-VN", **kw)
    p = ctx.new_page(); p.set_default_timeout(15000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    return p

def login(p, code, pw, new=None):
    p.goto(BASE + "/login"); p.fill("[name=emp]", code); p.fill("[name=password]", pw); p.click("text=Đăng nhập")
    if new:
        p.wait_for_url("**/change-password")
        p.fill("[name=current]", pw); p.fill("[name=next]", new); p.fill("[name=again]", new); p.click("text=Lưu")
    p.wait_for_url(re.compile(r"/(office|mobile/count)$"))

def create_user(p, code, name, role):
    p.goto(BASE + "/office/users"); expect(p.locator("tbody tr").first).to_be_visible()
    p.fill("[placeholder='Mã nhân viên']", code); p.fill("[placeholder='Họ tên']", name); p.select_option("[aria-label='Vai trò']", role)
    p.click("text=Tạo tài khoản")
    t = p.locator("[role=status]").inner_text()
    return re.search(r": (\S+) \(", t).group(1)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    admin = page_for(b, viewport={"width": 1366, "height": 850})
    login(admin, "qt01", FIRST, NEW)
    # mã hàng
    admin.goto(BASE + "/office/skus")
    admin.fill("[aria-label='Danh mục mã hàng']", "Mã SP (gốc)\tTên sản phẩm\tĐVT / quy cách\nTG-KG01\tKhăn giấy rút 3 lớp\tLên chuyền\tGói\t24\t60\t1095\nTG-KT01\tKhẩu trang 4D\t\tHộp\t50\nMASK-02\tKhẩu trang trẻ em")
    admin.click("button:text-is('Nạp')"); expect(admin.locator("[role=status]")).to_contain_text("Đã nạp 3 mã")
    expect(admin.locator("tr", has_text="TG-KG01")).to_contain_text("Lên chuyền")
    admin.fill("[aria-label='Danh sách gán ô']", "PL-E-01-05\tTG-KG01\nPL-H-03-01\tTG-KG01")
    admin.click("button:text-is('Gán')"); expect(admin.locator("p[role=alert]")).to_contain_text("Không có ô")
    admin.fill("[aria-label='Danh sách gán ô']", "PL-E-01-05\tTG-KG01")
    admin.click("button:text-is('Gán')"); expect(admin.locator("[role=status]")).to_contain_text("Đã gán 1 ô")
    keeper_pw = create_user(admin, "TK01", "Thủ kho thử", "KEEPER")
    staff_pw = create_user(admin, "NV01", "Nhân viên thử", "STAFF")
    # đếm trên PDA
    staff = page_for(b, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    login(staff, "NV01", staff_pw, NEW)
    def scan(code):
        staff.fill("#scan", code); staff.press("#scan", "Enter")
    scan("PL-H-03-01"); expect(staff.locator("p[role=alert]")).to_contain_text("Không có ô")
    scan("8000:PL-E-01-05"); expect(staff.get_by_text("PL-E-01-05", exact=True)).to_be_visible()
    assert staff.input_value("#sku") == "TG-KG01"
    staff.click("text=+ Thêm dòng"); expect(staff.locator("p[role=alert]")).to_contain_text("Nhập đủ")
    staff.fill("#lot", "l261201"); staff.fill("#exp", "2029-12-01"); staff.fill("#cases", "10"); staff.fill("#loose", "5")
    staff.click("text=Báo ô trống"); expect(staff.locator("p[role=alert]")).to_contain_text("chưa bấm Thêm dòng")
    staff.click("text=+ Thêm dòng")
    staff.screenshot(path=f"{SHOTS}/pda.png", full_page=True)
    # gửi hai lần liên tiếp: chỉ được một phiếu
    staff.locator("button", has_text="Gửi phiếu").dblclick()
    expect(staff.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    scan_again = "PL-E-01-05"; staff.wait_for_timeout(1600); scan(scan_again)
    expect(staff.get_by_text("Ô này đang có phiếu chờ duyệt")).to_be_visible()
    # quyền: nhân viên kho không xem tài khoản / tồn
    r = staff.evaluate("""async()=>{const f=async a=>{const r=await fetch('/api/rpc/'+a,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q:'',wh:'8000'})});return [r.status,(await r.json()).error]};return [await f('stock.list'),await f('user.list')]}""")
    assert all(s == 400 and "quyền" in m for s, m in r), r
    # chặn gửi chéo trang và truy cập không đăng nhập
    for origin, want in (("https://evil.example", 403), (BASE, 401)):
        req = urllib.request.Request(BASE + "/api/rpc/overview", data=b"{}", headers={"Content-Type": "application/json", "Origin": origin})
        try: urllib.request.urlopen(req); raise AssertionError("phải bị chặn")
        except urllib.error.HTTPError as e: assert e.code == want, (origin, e.code)
    # duyệt
    keeper = page_for(b, viewport={"width": 1366, "height": 850})
    login(keeper, "TK01", keeper_pw, NEW)
    keeper.goto(BASE + "/office/count"); expect(keeper.locator("[data-doc]")).to_have_count(1)
    expect(keeper.locator("[data-doc]")).to_contain_text("245")
    keeper.screenshot(path=f"{SHOTS}/count.png")
    keeper.click("button:text-is('Duyệt')"); expect(keeper.locator("[role=status]")).to_contain_text("Đã duyệt")
    keeper.goto(BASE + "/office/stock"); expect(keeper.locator("tbody tr")).to_have_count(1); expect(keeper.locator("tbody")).to_contain_text("245")
    with keeper.expect_download() as dl: keeper.click("text=Xuất CSV")
    assert "TG-KG01" in open(dl.value.path(), encoding="utf-8-sig").read()
    keeper.goto(BASE + "/office/map"); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(2089)
    keeper.locator("rect[data-lane='PL-E-01-05']").first.click(); expect(keeper.locator("aside tbody")).to_contain_text("L261201")
    keeper.screenshot(path=f"{SHOTS}/map.png", full_page=True)
    keeper.emulate_media(color_scheme="dark"); keeper.screenshot(path=f"{SHOTS}/map-dark.png"); keeper.emulate_media(color_scheme="light")
    keeper.locator("rect[data-area='QT-HOAN']").click(); expect(keeper.locator("aside h2")).to_have_text("QT-HOAN")
    keeper.click("[aria-label='Phóng to']"); expect(keeper.locator(".zoom .m")).to_have_text("150%"); keeper.click("[aria-label='Thu nhỏ']")
    keeper.goto(BASE + "/office/labels"); keeper.click("text=Tạo tem"); expect(keeper.locator(".label")).to_have_count(16)
    expect(keeper.locator(".label svg")).to_have_count(16); keeper.screenshot(path=f"{SHOTS}/labels.png")
    keeper.pdf(path=f"{SHOTS}/labels.pdf", prefer_css_page_size=True)
    keeper.goto(BASE + "/office"); expect(keeper.get_by_text("1/183", exact=True)).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/overview.png")
    admin.goto(BASE + "/office/audit"); expect(admin.locator("tbody")).to_contain_text("COUNT_APPROVE")
    # kho 6000 (SG2): đổi kho trên máy tính
    keeper.goto(BASE + "/office/map"); keeper.select_option("[aria-label='Kho']", "6000")
    expect(keeper.get_by_role("heading", name="Sơ đồ Kho 6000 (SG2)")).to_be_visible(); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(3296)
    keeper.locator("rect[data-lane='PL-A-01-01']").first.click()
    keeper.fill("aside input", "TG-KG01"); keeper.click("aside button:text-is('Lưu')"); expect(keeper.locator("aside [class=msg]")).to_contain_text("Đã lưu")
    keeper.screenshot(path=f"{SHOTS}/map-sg2.png", full_page=True)
    keeper.goto(BASE + "/office/stock"); expect(keeper.get_by_role("heading", name="Tồn kho theo vị trí · Kho 6000 (SG2)")).to_be_visible()
    expect(keeper.get_by_text("Chưa có tồn")).to_be_visible()
    keeper.goto(BASE + "/office/labels"); keeper.select_option("[aria-label='Dãy']", "PL-A-02"); keeper.click("text=Tạo tem"); expect(keeper.locator(".label svg")).to_have_count(20)
    expect(keeper.locator(".label").first).to_contain_text("Kho 6000 (SG2)")
    # PDA đang ở kho 8000, quét tem 6000 thì chuyển kho theo tem
    assert staff.input_value("[aria-label='Kho']") == "8000"
    staff.click("text=Quét ô khác"); staff.wait_for_timeout(1600)
    scan("4000:PL-A-01-01"); expect(staff.locator("p[role=alert]")).to_contain_text("chưa được khai báo")
    scan("6000:PL-A-01-01"); expect(staff.get_by_text("PL-A-01-01", exact=True)).to_be_visible()
    assert staff.input_value("[aria-label='Kho']") == "6000" and staff.is_disabled("[aria-label='Kho']")
    expect(staff.locator("svg.map.mini rect.here")).to_have_count(1)
    staff.fill("#lot", "sg-01"); staff.fill("#exp", "2029-06-01"); staff.fill("#cases", "2"); staff.click("text=+ Thêm dòng")
    staff.screenshot(path=f"{SHOTS}/pda-sg2.png", full_page=True)
    staff.locator("button", has_text="Gửi phiếu").click(); expect(staff.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    expect(staff.locator("[aria-label='Kho']")).to_be_enabled()
    keeper.goto(BASE + "/office/count"); expect(keeper.locator("[data-doc]")).to_have_count(1); expect(keeper.locator("[data-doc]")).to_contain_text("PL-A-01-01")
    keeper.click("button:text-is('Duyệt')"); expect(keeper.locator("[role=status]")).to_contain_text("Đã duyệt")
    keeper.goto(BASE + "/office/stock"); expect(keeper.locator("tbody tr")).to_have_count(1); expect(keeper.locator("tbody")).to_contain_text("SG-01")
    keeper.select_option("[aria-label='Kho']", "8000"); expect(keeper.locator("tbody")).to_contain_text("L261201"); expect(keeper.locator("tbody")).not_to_contain_text("SG-01")
    keeper.select_option("[aria-label='Kho']", "6000"); keeper.goto(BASE + "/office"); expect(keeper.get_by_text("1/173", exact=True)).to_be_visible()
    keeper.screenshot(path=f"{SHOTS}/overview-sg2.png")
    # khóa tài khoản -> phiên đang mở mất hiệu lực
    keeper.emulate_media(color_scheme="dark"); keeper.goto(BASE + "/office/map"); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(3296); keeper.screenshot(path=f"{SHOTS}/map-sg2-dark.png", full_page=True); keeper.emulate_media(color_scheme="light")
    anon = page_for(b, viewport={"width": 390, "height": 760}); anon.goto(BASE + "/login"); anon.screenshot(path=f"{SHOTS}/login.png")
    admin.goto(BASE + "/office/users"); admin.locator("tr", has_text="NV01").locator("button").click()
    admin.uncheck("text=Đang dùng >> input"); admin.click("text=Cập nhật"); expect(admin.locator("tr", has_text="NV01")).to_contain_text("Đã khóa")
    staff.goto(BASE + "/mobile/count"); staff.wait_for_url("**/login")
    b.close()
assert not errors, errors
print("E2E ĐẠT. Ảnh ở", SHOTS)
