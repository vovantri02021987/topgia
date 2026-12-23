import re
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

def pick(p, text):
    """Chọn hàng: gõ tên / mã rồi chạm đúng dòng."""
    p.fill("#skuname", text); p.locator(".hits button.item", has_text=text if text.isupper() else "").first.click()

def at(p, d):
    expect(p.locator("#lot")).to_be_visible()
    if p.locator("#depth").count(): p.locator(f"#depth button:text-is('{d}')").click()

def cap(p, wh, zone):
    """Đọc thẻ sức chứa trên Tổng quan: (có hàng, còn trống, đang khóa, tổng vị trí)."""
    p.goto(BASE + "/office")
    card = p.locator(f"section[aria-label='Sức chứa theo khu'] > div:has(h3:text-is('{wh}')) .cap:has-text('{zone} ·')")
    expect(card).to_have_count(1)
    t = card.inner_text()
    occ = int(re.search(r"([\d.]+)\s*có hàng", t).group(1).replace(".", "")); emp = int(re.search(r"([\d.]+)\s*còn trống", t).group(1).replace(".", ""))
    lk = re.search(r"([\d.]+)\s*đang khóa", t); tot = int(re.search(r"/\s*([\d.]+)\s*vị trí", t).group(1).replace(".", ""))
    return occ, emp, int(lk.group(1).replace(".", "")) if lk else 0, tot

def nxt(p):
    p.locator("button", has_text="Tiếp:").click()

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
    admin.fill("[aria-label='Danh mục mã hàng']", "Mã SP (gốc)\tTên sản phẩm\tĐVT / quy cách\nTG-KG01\tKhăn giấy rút 3 lớp\tLên chuyền\tGói\t24\t60\t1095\nTG-KT01\tKhẩu trang 4D\t\tHộp\t1\t50\nMASK-02\tKhẩu trang trẻ em")
    admin.click("button:text-is('Nạp')"); expect(admin.locator("[role=status]")).to_contain_text("Đã nạp 3 mã")
    admin.fill("[placeholder^='Tìm mã']", "TG-KG01"); expect(admin.get_by_role("button", name=re.compile(r"^Chưa phân nhóm \d+"))).to_be_visible(); expect(admin.locator("tr", has_text="TG-KG01")).to_contain_text("Giấy ăn")  # đoán theo tên
    admin.get_by_label("Nhóm hàng của TG-KG01").select_option("Mẹ và bé"); expect(admin.locator("[role=status]")).to_contain_text("Đã đổi nhóm của TG-KG01")
    admin.get_by_role("button", name=re.compile(r"^Mẹ và bé \d+")).click(); expect(admin.locator("tbody tr")).to_have_count(1); expect(admin.locator("tbody")).to_contain_text("TG-KG01")
    admin.screenshot(path=f"{SHOTS}/nhom-hang.png", full_page=True); admin.get_by_role("button", name="Tất cả").click()
    expect(admin.locator("tr", has_text="TG-KG01")).to_contain_text("Lên chuyền")
    admin.fill("[aria-label='Danh sách gán hàng']", "PL-E-01-01-05\tTG-KG01\nPL-H-03-01-01\tTG-KG01")
    admin.click("button:text-is('Gán')"); expect(admin.locator("p[role=alert]")).to_contain_text("Không có hàng")
    admin.fill("[aria-label='Danh sách gán hàng']", "PL-E-01-01-05\tTG-KG01")
    admin.click("button:text-is('Gán')"); expect(admin.locator("[role=status]")).to_contain_text("Đã gán 1 hàng")
    keeper_pw = create_user(admin, "TK01", "Thủ kho thử", "KEEPER")
    staff_pw = create_user(admin, "NV01", "Nhân viên thử", "STAFF")
    lead_pw = create_user(admin, "TT01", "Tổ trưởng thử", "LEAD")
    # đếm trên PDA
    staff = page_for(b, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    login(staff, "NV01", staff_pw, NEW)
    def scan(code):
        staff.fill("#scan", code); staff.press("#scan", "Enter")
    scan("PL-H-03-01-01"); expect(staff.locator("p[role=alert]")).to_contain_text("Không có hàng")
    scan("8000:PL-E-01-01-05"); expect(staff.get_by_text("PL-E-01-01-05", exact=True)).to_be_visible()
    expect(staff.locator(".product")).to_contain_text("TG-KG01"); expect(staff.locator(".steps")).to_contain_text("Bước 2/3")
    nxt(staff); expect(staff.locator("p[role=alert]")).to_contain_text("Chạm chọn vị trí")
    at(staff, "01"); expect(staff.get_by_label("Số lô (không bắt buộc)")).to_be_visible(); nxt(staff); expect(staff.locator("p[role=alert]")).to_contain_text("Nhập số pallet nguyên")
    expect(staff.locator("#exp")).to_have_count(0)
    staff.fill("#lot", "l261201"); staff.fill("#pallets", "10"); staff.fill("#loose", "5"); expect(staff.locator("#total")).to_have_text("605 thùng/kiện")
    staff.screenshot(path=f"{SHOTS}/dem-2-nhap.png", full_page=True)
    nxt(staff); expect(staff.locator(".counted")).to_contain_text("605"); staff.screenshot(path=f"{SHOTS}/dem-3-kiem-tra.png", full_page=True)
    # gửi hai lần liên tiếp: chỉ được một phiếu
    staff.locator("button", has_text="Gửi phiếu").dblclick()
    expect(staff.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    scan_again = "PL-E-01-01-05"; staff.wait_for_timeout(1600); scan(scan_again)
    expect(staff.get_by_text("Hàng này đang có phiếu chờ duyệt")).to_be_visible()
    # quyền: nhân viên kho không xem tài khoản / tồn
    r = staff.evaluate("""async()=>{const f=async a=>{const r=await fetch('/api/rpc/'+a,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({q:'',wh:'8000'})});return [r.status,(await r.json()).error]};return [await f('stock.list'),await f('user.list')]}""")
    assert all(s == 400 and "quyền" in m for s, m in r), r
    # chặn gửi chéo trang và truy cập không đăng nhập
    for origin, want in (("https://evil.example", 403), (BASE, 401)):
        req = urllib.request.Request(BASE + "/api/rpc/overview", data=b"{}", headers={"Content-Type": "application/json", "Origin": origin})
        try: urllib.request.urlopen(req); raise AssertionError("phải bị chặn")
        except urllib.error.HTTPError as e: assert e.code == want, (origin, e.code)
    # tổ trưởng chỉ xem: không có nút duyệt, không có hàng nạp danh mục / gán hàng
    lead = page_for(b, viewport={"width": 1366, "height": 850})
    login(lead, "TT01", lead_pw, NEW)
    lead.goto(BASE + "/office/count"); expect(lead.locator("[data-doc]")).to_have_count(1); expect(lead.get_by_text("Bạn chỉ xem được phiếu")).to_be_visible()
    expect(lead.locator("button:text-is('Duyệt')")).to_have_count(0); expect(lead.locator("button:text-is('Từ chối')")).to_have_count(1)
    lead.screenshot(path=f"{SHOTS}/to-truong-duyet.png")
    lead.goto(BASE + "/office/skus"); expect(lead.locator("tbody tr").first).to_be_visible()
    expect(lead.locator("textarea")).to_have_count(0); lead.screenshot(path=f"{SHOTS}/to-truong-ma-hang.png")
    # nhân viên kho gõ thẳng địa chỉ văn phòng thì về màn hình PDA
    for path in ("/office", "/office/ops", "/office/skus"):
        staff.goto(BASE + path); staff.wait_for_url("**/mobile/count")
    staff.goto(BASE + "/mobile/count"); scan("PL-E-01-01-05"); expect(staff.get_by_text("Hàng này đang có phiếu chờ duyệt")).to_be_visible()
    # duyệt
    keeper = page_for(b, viewport={"width": 1366, "height": 850})
    login(keeper, "TK01", keeper_pw, NEW)
    keeper.goto(BASE + "/office/count"); expect(keeper.locator("[data-doc]")).to_have_count(1)
    expect(keeper.locator("[data-doc]")).to_contain_text("605")
    keeper.screenshot(path=f"{SHOTS}/count.png")
    expect(keeper.locator("[data-self-approve]")).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/count-chay-thu.png")
    # công tắc chạy thử: Quản trị tắt thì cảnh báo biến mất; luật chạy thật (người đếm không tự duyệt) giữ cho các bước sau
    admin.goto(BASE + "/office/users"); sw = admin.locator("[data-self-approve-switch]"); expect(sw).to_contain_text("BẬT"); admin.screenshot(path=f"{SHOTS}/cong-tac-tu-duyet-bat.png")
    sw.get_by_role("button", name="Tắt chế độ chạy thử").click(); expect(sw).to_contain_text("TẮT"); admin.screenshot(path=f"{SHOTS}/cong-tac-tu-duyet-tat.png")
    keeper.reload(); expect(keeper.locator("[data-doc]")).to_have_count(1); expect(keeper.locator("[data-self-approve]")).to_have_count(0)
    keeper.screenshot(path=f"{SHOTS}/nut-duyet-xanh.png"); keeper.emulate_media(color_scheme="dark"); keeper.screenshot(path=f"{SHOTS}/nut-duyet-xanh-toi.png"); keeper.emulate_media(color_scheme="light")
    keeper.click("button:text-is('Duyệt')"); expect(keeper.locator("[role=status]")).to_contain_text("Đã duyệt")
    keeper.goto(BASE + "/office/stock"); expect(keeper.locator(".stockloc tbody tr")).to_have_count(1); expect(keeper.locator(".stockloc tbody")).to_contain_text("605"); expect(keeper.locator(".skucard h2")).to_contain_text("Tồn kho theo SKU"); expect(keeper.locator(".skucard tbody tr").first).to_be_visible()
    with keeper.expect_download() as dl: keeper.click("text=Xuất CSV")
    assert "TG-KG01" in open(dl.value.path(), encoding="utf-8-sig").read()
    keeper.goto(BASE + "/office/map"); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(2089)
    keeper.locator("rect[data-lane='PL-E-01-01-05']").first.click(); expect(keeper.locator("aside tbody")).to_contain_text("L261201")
    expect(keeper.locator("aside .racksku")).to_contain_text("PL-E-01"); expect(keeper.locator("aside .racksku")).to_contain_text("TG-KG01"); expect(keeper.locator("aside .racksku")).to_contain_text("đúng quy định"); keeper.screenshot(path=f"{SHOTS}/map-ma-theo-day.png", full_page=True)
    keeper.screenshot(path=f"{SHOTS}/map.png", full_page=True)
    # Tìm mã hàng trên sơ đồ: gõ tên không dấu -> một mã khớp -> mọi vị trí chứa mã được tô sáng
    f = keeper.get_by_label("Tìm mã hàng hoặc tên hàng"); f.fill("TG-KG01")
    expect(keeper.locator("svg.map .c.hit")).to_have_count(1); expect(keeper.locator(".skulocate")).to_contain_text("PL-E-01-01-05-01")
    keeper.screenshot(path=f"{SHOTS}/map-tim-ma-hang.png", full_page=True)
    keeper.locator(".skulocate .chip").first.click(); expect(keeper.locator("aside h2")).to_contain_text("PL-E-01-01-05")
    keeper.get_by_role("button", name="Xóa").first.click(); expect(keeper.locator("svg.map .c.hit")).to_have_count(0)
    # Cất hàng từ sơ đồ: chọn hàng PL rồi mở tab Cất hàng -> thấy mã được phép của dãy, bấm để chọn nhanh
    keeper.locator("rect[data-lane='PL-E-01-01-05']").first.click(); keeper.locator("aside").get_by_role("button", name="Cất hàng", exact=True).click()
    expect(keeper.locator("aside .racksku")).to_contain_text("TG-KG01"); keeper.screenshot(path=f"{SHOTS}/cat-hang-ma-theo-day.png", full_page=True)
    keeper.locator("aside .racksku .item", has_text="TG-KG01").click(); expect(keeper.locator("aside")).to_contain_text("Số pallet nguyên")
    keeper.locator("aside").get_by_role("button", name="Xem", exact=True).click()
    f.fill("zzzz-khong-co"); expect(keeper.get_by_text("Không thấy mã hàng nào khớp.")).to_be_visible(); keeper.get_by_role("button", name="Xóa").first.click()
    # Màu theo nhóm hàng: vị trí có hàng tô màu nhóm (TG-KG01 = Mẹ và bé -> --g6), chú giải liệt kê 9 nhóm
    keeper.get_by_role("button", name="Nhóm hàng").click(); expect(keeper.get_by_text("Chưa phân nhóm").last).to_be_visible()
    expect(keeper.locator(".legend ~ *, .row .m").filter(has_text="Mẹ và bé").first).to_be_visible()
    assert keeper.locator("rect[data-lane='PL-E-01-01-05']").first.evaluate("e=>e.closest('svg').querySelectorAll('rect[style*=\"--g\"],rect[fill*=\"--g\"]').length") >= 1
    keeper.screenshot(path=f"{SHOTS}/map-mau-nhom-hang.png", full_page=True); keeper.get_by_role("button", name="Trạng thái").click()
    keeper.emulate_media(color_scheme="dark"); keeper.screenshot(path=f"{SHOTS}/map-dark.png"); keeper.emulate_media(color_scheme="light")
    keeper.locator("rect[data-area='QT-HOAN']").click(); expect(keeper.locator("aside h2")).to_have_text("QT-HOAN")
    keeper.click("[aria-label='Phóng to']"); expect(keeper.locator(".zoom .m")).to_have_text("150%"); keeper.click("[aria-label='Thu nhỏ']")
    # Vận hành khu PL: sơ đồ tô theo mức lấp đầy; bấm một ô -> chọn đúng 1 mã được phép + mức 50%; không có thao tác chuyển vị trí
    keeper.goto(BASE + "/office/pl"); expect(keeper.get_by_role("heading", name=re.compile("Vận hành khu PL · Kho 8000"))).to_be_visible()
    expect(keeper.locator(".plkpi")).to_contain_text("Tỷ lệ lấp đầy khu PL"); expect(keeper.get_by_role("button", name=re.compile("Chuyển"))).to_have_count(0)
    cell = keeper.locator("rect[data-bin='PL-E-01-01-05-01']").first; expect(cell).to_have_attribute("fill", "var(--fnew)")
    cell.click(); expect(keeper.locator("aside h2")).to_have_text("PL-E-01-01-05-01"); expect(keeper.locator(".plsku .item")).to_have_count(1); expect(keeper.locator(".plsku .item")).to_contain_text("TG-KG01")
    expect(keeper.get_by_role("button", name="Chọn mức lấp đầy")).to_be_disabled()
    keeper.get_by_role("button", name="50%", exact=True).click(); keeper.get_by_role("button", name="Lưu", exact=True).click()
    expect(keeper.locator("aside .msg[role=status]")).to_contain_text("Đã lưu PL-E-01-01-05-01: 50% · TG-KG01")
    expect(keeper.locator("rect[data-bin='PL-E-01-01-05-01']").first).to_have_attribute("fill", "url(#fill-half)")
    expect(keeper.locator(".plkpi .card").nth(2)).to_contain_text("Ô đầy 50%"); expect(keeper.locator(".plkpi .card").nth(2).locator(".n")).to_have_text("1"); keeper.screenshot(path=f"{SHOTS}/van-hanh-pl-50.png", full_page=True)
    keeper.get_by_role("button", name="100%", exact=True).click(); keeper.get_by_role("button", name="Lưu", exact=True).click()
    expect(keeper.locator("rect[data-bin='PL-E-01-01-05-01']").first).to_have_attribute("fill", "var(--f100)")
    expect(keeper.locator("aside details.plallow")).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/van-hanh-pl-100.png", full_page=True)
    keeper.get_by_role("button", name="0%", exact=True).click(); keeper.locator(".plsku .item").click(); keeper.get_by_role("button", name="Lưu", exact=True).click()
    expect(keeper.locator("rect[data-bin='PL-E-01-01-05-01']").first).to_have_attribute("fill", "var(--f0)"); expect(keeper.locator("aside")).not_to_contain_text("Cần châm hàng (0")
    keeper.select_option("[aria-label='Kho']", "6000"); expect(keeper.get_by_role("heading", name=re.compile("Kho SG 2"))).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/van-hanh-pl-sg2.png", full_page=True); keeper.select_option("[aria-label='Kho']", "8000")
    keeper.goto(BASE + "/office/labels"); keeper.select_option("[aria-label='Dãy']", "8000:PL-E-01"); keeper.click("text=Tạo tem"); expect(keeper.locator(".label")).to_have_count(16)
    expect(keeper.locator(".label svg")).to_have_count(16); keeper.screenshot(path=f"{SHOTS}/labels.png")
    keeper.pdf(path=f"{SHOTS}/labels.pdf", prefer_css_page_size=True)
    def pdf_info(f):
        b = open(f, "rb").read(); n = len(re.findall(rb"/Type\s*/Page[^s]", b)); m = re.search(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", b)
        return n, round(float(m.group(1))), round(float(m.group(2)))
    r5 = pdf_info(f"{SHOTS}/labels.pdf"); assert r5 == (16, 595, 420), ("A5 ngang", r5)
    keeper.select_option("[aria-label='Khổ giấy']", "a4"); expect(keeper.get_by_role("button", name=re.compile(r"In 16 tem \(8 tờ\)"))).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/labels-a4.png")
    keeper.pdf(path=f"{SHOTS}/labels-a4.pdf", prefer_css_page_size=True); r4 = pdf_info(f"{SHOTS}/labels-a4.pdf")
    assert r4 == (8, 595, 842), ("A4 dọc 2 tem", r4)
    keeper.select_option("[aria-label='Khổ giấy']", "a5")
    for w in (1900, 1280, 900, 420):
        keeper.set_viewport_size({"width": w, "height": 800}); keeper.goto(BASE + "/office/stock"); keeper.screenshot(path=f"{SHOTS}/header-{w}.png", clip={"x": 0, "y": 0, "width": w, "height": 130})
    keeper.set_viewport_size({"width": 1900, "height": 800}); keeper.goto(BASE + "/office/stock"); logo = keeper.locator("header .brand").bounding_box(); tab = keeper.locator("header nav[aria-label='Nhóm chức năng'] a").first.bounding_box()
    assert abs((logo["y"] + logo["height"] / 2) - (tab["y"] + tab["height"] / 2)) < 12, ("Menu không ngang hàng logo", logo, tab)
    keeper.goto(BASE + "/office/labels")
    keeper.set_viewport_size({"width": 1280, "height": 360}); keeper.goto(BASE + "/office/skus"); expect(keeper.locator(".totop")).to_have_count(0)
    keeper.evaluate("document.body.style.minHeight = '3000px'"); keeper.evaluate("window.scrollTo(0, 1200)"); expect(keeper.locator(".totop")).to_be_visible()
    hb = keeper.locator("header").first.bounding_box(); assert hb["y"] == 0, ("Thanh tiêu đề không cố định", hb); keeper.screenshot(path=f"{SHOTS}/header-co-dinh.png")
    tb = keeper.locator(".totop").bounding_box(); assert tb["x"] + tb["width"] > 1250 and tb["y"] + tb["height"] > 320, ("Nút lên đầu trang sai góc", tb)
    keeper.click(".totop"); keeper.wait_for_function("window.scrollY === 0"); expect(keeper.locator(".totop")).to_have_count(0)
    keeper.set_viewport_size({"width": 1900, "height": 800})
    keeper.goto(BASE + "/office/labels")
    # Tem theo từng vị trí pallet: mã mới có chuỗ -01 (vd PL-E-01-01-05-02)
    keeper.get_by_label("In theo từng vị trí pallet").check(); keeper.click("text=Tạo tem")
    expect(keeper.locator(".label b").first).to_have_text(re.compile(r"^P[LW]-[A-Z]-\d\d-01-\d\d-\d\d$")); keeper.screenshot(path=f"{SHOTS}/tem-vi-tri.png")
    keeper.get_by_label("In theo từng vị trí pallet").uncheck()
    keeper.goto(BASE + "/office"); expect(keeper.get_by_text("1/183", exact=True)).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/overview.png")
    admin.goto(BASE + "/office/audit"); expect(admin.locator("#nhat-ky tbody")).to_contain_text("COUNT_APPROVE")
    # kho 6000 (SG2): đổi kho trên máy tính
    keeper.goto(BASE + "/office/ops?do=move"); keeper.click("text=Chọn trên sơ đồ")
    kd = keeper.get_by_role("dialog"); kd.get_by_label("Khu vực cập nhật").select_option("PL-E"); keeper.wait_for_timeout(400); keeper.screenshot(path=f"{SHOTS}/khu-office-pl-e.png")
    kd.get_by_label("Khu vực cập nhật").select_option("PL"); keeper.wait_for_timeout(400); keeper.screenshot(path=f"{SHOTS}/khu-office-pl.png")
    kd.get_by_label("Khu vực cập nhật").select_option(""); kd.get_by_role("button", name="Đóng").click()
    keeper.goto(BASE + "/office/map"); keeper.select_option("[aria-label='Kho']", "6000")
    expect(keeper.get_by_role("heading", name="Sơ đồ Kho SG 2")).to_be_visible(); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(3296)
    keeper.locator("rect[data-lane='PL-A-01-01-01']").first.click()
    keeper.fill("aside input", "TG-KG01"); keeper.click("aside button:text-is('Lưu')"); expect(keeper.locator("aside [class=msg]")).to_contain_text("Đã lưu")
    keeper.screenshot(path=f"{SHOTS}/map-sg2.png", full_page=True)
    full = keeper.add_style_tag(content=".maprow{display:block!important}.maprow aside{display:none}.mapbox{max-height:none!important;overflow:visible!important}svg.map{max-height:none!important;width:1300px!important}main{max-width:none!important}"); keeper.locator("svg.map").screenshot(path=f"{SHOTS}/map-sg2-loi-di.png"); full.evaluate("e => e.remove()")
    keeper.goto(BASE + "/office/stock"); expect(keeper.get_by_role("heading", name="Tồn kho theo vị trí · Cả 2 kho")).to_be_visible()
    assert keeper.input_value("[aria-label='Kho']") == "ALL" and keeper.is_disabled("[aria-label='Kho']")  # Dữ liệu gộp 2 kho, không lọc
    keeper.goto(BASE + "/office/labels"); keeper.select_option("[aria-label='Dãy']", "6000:PL-A-02"); keeper.click("text=Tạo tem"); expect(keeper.locator(".label svg")).to_have_count(20)
    expect(keeper.locator(".label").first).to_contain_text("Kho SG 2")
    # PDA đang ở kho 8000, quét tem 6000 thì chuyển kho theo tem
    assert staff.input_value("[aria-label='Kho']") == "8000"
    staff.click("text=Quét hàng khác"); staff.wait_for_timeout(1600)
    scan("4000:PL-A-01-01-01"); expect(staff.locator("p[role=alert]")).to_contain_text("chưa được khai báo")
    scan("6000:PL-A-01-01-01"); expect(staff.get_by_text("PL-A-01-01-01", exact=True)).to_be_visible()
    assert staff.input_value("[aria-label='Kho']") == "6000" and staff.is_disabled("[aria-label='Kho']")
    expect(staff.locator("svg.map.mini rect.here")).to_have_count(1)
    at(staff, "01"); staff.fill("#lot", "sg-01"); staff.fill("#pallets", "2"); expect(staff.locator("#total")).to_have_text("120 thùng/kiện"); nxt(staff)
    staff.screenshot(path=f"{SHOTS}/pda-sg2.png", full_page=True)
    staff.locator("button", has_text="Gửi phiếu").click(); expect(staff.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    expect(staff.locator("[aria-label='Kho']")).to_be_enabled()
    keeper.goto(BASE + "/office/count"); expect(keeper.locator("[data-doc]")).to_have_count(1); expect(keeper.locator("[data-doc]")).to_contain_text("PL-A-01-01-01")
    expect(keeper.get_by_role("button", name="Duyệt tất cả (1)")).to_be_visible(); keeper.screenshot(path=f"{SHOTS}/duyet-tat-ca.png")
    keeper.get_by_role("button", name="Duyệt tất cả (1)").click(); expect(keeper.locator("[role=status]")).to_contain_text("Đã duyệt 1/1 phiếu")
    keeper.goto(BASE + "/office/stock"); expect(keeper.locator(".stockloc tbody tr", has_text="SG-01")).to_contain_text("Kho SG 2")  # gộp 2 kho: thấy cả hai
    expect(keeper.locator(".stockloc tbody tr", has_text="L261201").first).to_contain_text("Kho 8000")
    keeper.goto(BASE + "/office"); keeper.select_option("[aria-label='Kho']", "6000"); keeper.goto(BASE + "/office"); expect(keeper.get_by_text("1/173", exact=True)).to_be_visible()
    keeper.screenshot(path=f"{SHOTS}/overview-sg2.png")
    # sức chứa trên Tổng quan đổi theo thao tác của nhân viên
    pw0 = cap(keeper, "Kho 8000", "PW"); pl0 = cap(keeper, "Kho 8000", "PL")
    assert pw0[3] == 1540 and sum(pw0[:3]) == 1540 and pl0[3] == 549 and sum(pl0[:3]) == 549, (pw0, pl0)
    assert cap(keeper, "Kho SG 2", "PL")[0] >= 1
    # cất hàng mới nhập trên điện thoại
    staff.goto(BASE + "/mobile/receive"); staff.select_option("[aria-label='Kho']", "8000")
    expect(staff.locator(".tabs a")).to_have_count(7); expect(staff.locator(".tabs a").last).to_have_text("Kế hoạch ca")
    staff.screenshot(path=f"{SHOTS}/cat-1-chon-hang.png", full_page=True)
    staff.fill("#skuname", "KHONG-CO"); staff.press("#skuname", "Enter"); expect(staff.locator("p[role=alert]")).to_contain_text("Không có hàng nào")
    staff.fill("#skuname", "khau trang 4d")
    hit = staff.locator(".hits button.item"); expect(hit).to_have_count(1); expect(hit).to_contain_text("Khẩu trang 4D"); expect(hit).to_contain_text("TG-KT01")
    staff.screenshot(path=f"{SHOTS}/name-search.png", full_page=True)
    expect(staff.locator("p[role=alert]")).to_have_count(0)
    hit.click(); expect(staff.locator(".pname")).to_have_text("Khẩu trang 4D")
    expect(staff.locator("#rexp")).to_have_count(0)
    staff.fill("#rlot", "kt-01"); staff.fill("#rpallets", "4"); expect(staff.locator("#rtotal")).to_have_text("200 thùng/kiện"); staff.get_by_text("Thêm số phiếu giao").click(); staff.fill("#ref", "PGH-7")
    staff.screenshot(path=f"{SHOTS}/cat-2-so-luong.png", full_page=True); nxt(staff)
    staff.screenshot(path=f"{SHOTS}/cat-3-o-cat.png", full_page=True)
    scan("8000:PW-G-01-01-01"); expect(staff.locator("#todepth")).to_have_value("14"); expect(staff.locator("dl.summary")).to_contain_text("PW-G-01-01-01")
    staff.screenshot(path=f"{SHOTS}/cat-4-xac-nhan.png", full_page=True)
    staff.locator("button", has_text="Xác nhận cất").dblclick(); expect(staff.locator("[role=status]")).to_contain_text("Đã cất 200")
    staff.screenshot(path=f"{SHOTS}/cat-5-da-xong.png", full_page=True)
    pw1 = cap(keeper, "Kho 8000", "PW"); assert pw1[0] == pw0[0] + 1 and pw1[1] == pw0[1] - 1, ("cất hàng mới: PW có thêm 1 vị trí", pw0, pw1)
    # chuyển / châm hàng PW sang PL: nhân viên kho không thấy tồn
    staff.goto(BASE + "/mobile/move"); staff.screenshot(path=f"{SHOTS}/chuyen-1-o-lay.png", full_page=True); scan("PW-G-01-01-01")
    card = staff.locator(".product"); expect(card).to_contain_text("TG-KT01"); expect(card).to_contain_text("Lô KT-01"); expect(card).not_to_contain_text("200")
    staff.fill("#mpallets", "99"); nxt(staff)
    # gợi ý không liệt kê chính hàng đang lấy
    expect(staff.locator("summary", has_text="Gợi ý hàng")).to_be_visible(); expect(staff.locator("details button b:text-is('PW-G-01-01-01')")).to_have_count(0)
    staff.screenshot(path=f"{SHOTS}/chuyen-3-goi-y.png", full_page=True); scan("PL-E-01-01-07"); staff.locator("button", has_text="xác nhận chuyển").click()
    expect(staff.locator("p[role=alert]")).to_contain_text("Không đủ hàng")
    staff.click("button:text-is('Sửa số lượng')"); staff.fill("#mpallets", "1"); staff.screenshot(path=f"{SHOTS}/chuyen-2-so-luong.png", full_page=True); nxt(staff)
    expect(staff.locator("dl.summary")).to_contain_text("PL-E-01-01-07"); staff.screenshot(path=f"{SHOTS}/chuyen-4-xac-nhan.png", full_page=True)
    staff.locator("button", has_text="xác nhận chuyển").dblclick(); expect(staff.locator("[role=status]")).to_contain_text("Đã chuyển · CV-")
    pw2 = cap(keeper, "Kho 8000", "PW"); pl1 = cap(keeper, "Kho 8000", "PL")
    assert pw2 == pw1, ("PW vẫn còn hàng nên không đổi", pw1, pw2); assert pl1[0] == pl0[0] + 1 and pl1[1] == pl0[1] - 1, ("châm PW sang PL: PL có thêm 1 vị trí", pl0, pl1)
    keeper.screenshot(path=f"{SHOTS}/overview-suc-chua.png", full_page=True)
    staff.goto(BASE + "/mobile/lane"); scan("PL-E-01-01-07"); expect(staff.locator(".line")).to_contain_text("TG-KT01")
    expect(staff.get_by_text("Khóa hàng hỏng")).to_have_count(0); expect(staff.get_by_role("link", name="Sửa tồn hàng")).to_have_count(0)
    # thủ kho: từ sơ đồ sang sửa thông tin hàng
    keeper.goto(BASE + "/office/map"); keeper.select_option("[aria-label='Kho']", "8000")
    expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(2089)
    expect(keeper.locator("rect[data-lane='PL-E-01-01-07'][fill='var(--full)']")).to_have_count(1)
    expect(keeper.locator("rect[data-lane='PW-G-01-01-01']").nth(13)).to_have_attribute("fill", "var(--full)")
    expect(keeper.locator("rect[data-lane='PW-G-01-01-01']").nth(12)).to_have_attribute("fill", "var(--pw)")
    expect(keeper.locator("rect[data-lane='PL-E-01-01-08']").first).to_have_attribute("fill", "var(--pl)")
    keeper.screenshot(path=f"{SHOTS}/map-mau-co-hang.png", full_page=True)
    keeper.locator("rect[data-lane='PL-E-01-01-07']").first.click(); expect(keeper.locator("aside tbody")).to_contain_text("KT-01")
    keeper.screenshot(path=f"{SHOTS}/map-lane.png")
    keeper.click("aside >> text=Sửa hàng"); expect(keeper.get_by_role("heading", name="Hàng hóa trong hàng")).to_be_visible()
    keeper.click("button:text-is('Gán mã')"); keeper.fill("#scan", "TG-KT01"); keeper.press("#scan", "Enter"); expect(keeper.locator("[role=status]")).to_contain_text("Đã gán TG-KT01")
    keeper.click("[aria-label='Sát cột vị trí 02']"); expect(keeper.locator("[aria-label='Sát cột vị trí 02']")).to_have_attribute("aria-pressed", "true")
    keeper.fill("#lockwhy", "hỏng nền"); keeper.click("button:text-is('Khóa hàng')"); expect(keeper.get_by_text("Hàng đang khóa: hỏng nền")).to_be_visible()
    keeper.screenshot(path=f"{SHOTS}/office-lane.png", full_page=True)
    staff.goto(BASE + "/mobile/receive"); staff.fill("#skuname", "TG-KT01"); staff.press("#skuname", "Enter"); staff.fill("#rlot", "KT-01"); staff.fill("#rloose", "5"); nxt(staff)
    scan("PL-E-01-01-07"); expect(staff.locator("p[role=alert]")).to_contain_text("đang khóa"); expect(staff.locator("dl.summary")).to_have_count(0)
    keeper.click("button:text-is('Mở khóa hàng')"); expect(keeper.locator("[role=status]")).to_contain_text("Đã mở khóa")
    # quét tem kho khác trên trang thao tác của web: không mất hàng vừa quét
    keeper.goto(BASE + "/office/ops?do=lane"); keeper.fill("#scan", "6000:PL-A-01-01-01"); keeper.press("#scan", "Enter")
    expect(keeper.get_by_text("PL-A-01-01-01", exact=True).first).to_be_visible(); assert keeper.input_value("[aria-label='Kho']") == "6000"
    # sửa tồn trực tiếp trên web, người khác duyệt
    keeper.goto(BASE + "/office/ops?do=count&lane=8000:PL-E-01-01-07&edit=1"); expect(keeper.get_by_text("Đang sửa tồn của hàng")).to_be_visible()
    keeper.click("button:text-is('Sửa')"); expect(keeper.locator("#pallets")).to_have_value("1"); keeper.fill("#pallets", "0"); keeper.fill("#loose", "45"); nxt(keeper)
    keeper.click("text=Gửi phiếu (1 dòng)"); expect(keeper.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    admin.goto(BASE + "/office/count"); expect(admin.locator("[data-doc]")).to_contain_text("Sửa tồn trực tiếp")
    admin.click("button:text-is('Duyệt')"); expect(admin.locator("[role=status]")).to_contain_text("Đã duyệt")
    keeper.goto(BASE + "/office/moves"); body = keeper.locator("tbody")
    for t in ("Nhập mới", "Chuyển đi", "Chuyển đến", "Điều chỉnh sau đếm", "PGH-7"): expect(body).to_contain_text(t)
    keeper.screenshot(path=f"{SHOTS}/moves.png", full_page=True)
    with keeper.expect_download() as dl: keeper.click("text=Xuất CSV")
    assert "CV-" in open(dl.value.path(), encoding="utf-8-sig").read()
    keeper.fill("[aria-label='Tìm trong thẻ kho']", "KHONGCO"); expect(keeper.get_by_text("Chưa có biến động")).to_be_visible()
    # cập nhật trực tiếp trên sơ đồ: bấm hàng nào thao tác hàng đó
    keeper.goto(BASE + "/office/map"); keeper.select_option("[aria-label='Kho']", "8000")
    keeper.get_by_label("Tìm mã hàng hoặc tên hàng").fill("khau trang 4d"); expect(keeper.locator(".skulocate")).to_contain_text("vị trí pallet ở")
    assert keeper.locator("svg.map .c.hit").count() >= 2; keeper.screenshot(path=f"{SHOTS}/map-tim-nhieu-vi-tri.png", full_page=True); keeper.get_by_role("button", name="Xóa").first.click()
    pw = keeper.locator("rect[data-lane='PW-G-01-01-01']"); pl = keeper.locator("rect[data-lane='PL-E-01-01-07']"); aside = keeper.locator("aside")
    pw.nth(12).click(); aside.get_by_role("button", name="Cất hàng", exact=True).click()
    expect(aside).to_contain_text("Sẽ cất vào hàng: PW-G-01-01-01")
    keeper.fill("#skuname", "TG-KT01"); keeper.press("#skuname", "Enter"); expect(keeper.locator("#rlot")).to_be_visible()
    keeper.fill("#rlot", "KT-01"); keeper.fill("#rloose", "10")
    pw.nth(11).click(); nxt(keeper); expect(keeper.locator("#todepth")).to_have_value("12")
    keeper.locator("aside button", has_text="xác nhận cất").click(); expect(keeper.locator("aside [role=status]")).to_contain_text("Đã cất 10")
    aside.get_by_role("button", name="Chuyển hàng", exact=True).click(); keeper.fill("#mloose", "4")
    pl.nth(1).click(); expect(aside).to_contain_text("Đã chọn hàng đến: PL-E-01-01-07"); nxt(keeper); expect(keeper.locator("#todepth")).to_have_value("2")
    expect(keeper.locator("svg.map rect.c.sel.to")).to_have_count(3)
    keeper.screenshot(path=f"{SHOTS}/map-update.png")
    keeper.locator("aside button", has_text="xác nhận chuyển").click(); expect(keeper.locator("aside [role=status]")).to_contain_text("Đã chuyển · CV-")
    aside.get_by_role("button", name="Xem", exact=True).click(); expect(keeper.locator("aside tbody")).to_contain_text("4 thùng/kiện")
    # sửa tồn trên sơ đồ: bấm vị trí cùng hàng để chọn vị trí sâu, đổi thao tác khi còn dòng chưa gửi thì hỏi lại
    aside.get_by_role("button", name="Sửa tồn", exact=True).click(); expect(keeper.get_by_text("Đang sửa tồn của hàng")).to_be_visible()
    pl.nth(0).click(); expect(keeper.locator("#depth button[aria-pressed=true]")).to_have_text("01")
    expect(keeper.locator("aside .product")).to_contain_text("TG-KT01"); keeper.fill("#lot", "KT-01"); keeper.fill("#loose", "1"); nxt(keeper)
    keeper.locator("aside button", has_text="Gửi phiếu").click(); expect(keeper.locator("aside [role=status]")).to_contain_text("Đã gửi KD-")
    expect(keeper.locator("svg.map rect.wait[data-lane='PL-E-01-01-07']").first).to_be_visible()
    # cất nhiều vị trí pallet cùng lúc: bấm nhiều vị trí trên sơ đồ, nhập một lần, cất trong một giao dịch
    pw6 = keeper.locator("rect[data-lane='PW-G-01-01-06']"); pw7 = keeper.locator("rect[data-lane='PW-G-01-01-07']")
    aside.get_by_role("button", name="Xem", exact=True).click(); pw6.nth(13).click(); aside.get_by_role("button", name="Cất hàng", exact=True).click()
    keeper.fill("#skuname", "TG-KT01"); keeper.press("#skuname", "Enter"); expect(keeper.locator("#rlot")).to_be_visible()
    keeper.locator("aside input[type=checkbox]").check(); keeper.fill("#rlot", "KT-ML"); keeper.fill("#rpallets", "1"); keeper.fill("#rloose", "0"); nxt(keeper)
    expect(keeper.locator("aside [data-spots]")).to_contain_text("Đã chọn 0 vị trí")
    pw6.nth(13).click(); pw6.nth(12).click(); pw7.nth(13).click(); pw7.nth(13).click(); pw7.nth(12).click()
    expect(keeper.locator("aside [data-spots]")).to_contain_text("Đã chọn 3 vị trí"); expect(keeper.locator("svg.map rect.c.sel.to")).to_have_count(3)
    keeper.locator("aside [data-spots] button", has_text="Chọn hết vị trí trống của hàng PW-G-01-01-07").click(); expect(keeper.locator("aside [data-spots]")).to_contain_text("Đã chọn 16 vị trí")
    keeper.locator("aside [data-spots] button", has_text="Bỏ chọn tất cả").click(); pw6.nth(13).click(); pw6.nth(12).click(); pw7.nth(13).click()
    keeper.screenshot(path=f"{SHOTS}/cat-nhieu-1-chon.png")
    keeper.locator("aside [data-spots] button", has_text="Tiếp: kiểm tra lại").click(); expect(keeper.locator("aside dl.summary")).to_contain_text("3 vị trí pallet")
    keeper.screenshot(path=f"{SHOTS}/cat-nhieu-2-kiem-tra.png")
    # mỗi vị trí một số lượng riêng: sửa vị trí PW-G-01-01-07-14 thành 5 thùng lẻ, các vị trí khác giữ mặc định
    expect(keeper.locator("aside .qgrid .qrow")).to_have_count(3)
    before = keeper.locator("aside dl.summary").inner_text()
    keeper.locator("aside .qgrid input[aria-label='Số thùng/kiện lẻ PW-G-01-01-07-14']").fill("5")
    assert keeper.locator("aside dl.summary").inner_text() != before, "tổng không đổi khi sửa số lượng riêng"
    keeper.screenshot(path=f"{SHOTS}/cat-nhieu-2b-so-luong-rieng.png")
    keeper.locator("aside .qgrid input[aria-label='Số pallet nguyên PW-G-01-01-06-14']").fill("x")
    keeper.locator("aside button", has_text="xác nhận cất").click(); expect(keeper.locator("aside [role=alert]")).to_contain_text("PW-G-01-01-06-14")
    keeper.locator("aside .qgrid input[aria-label='Số pallet nguyên PW-G-01-01-06-14']").fill("1")
    keeper.locator("aside button", has_text="xác nhận cất").click(); expect(keeper.locator("aside [role=status]")).to_contain_text("vào 3 vị trí pallet")
    keeper.screenshot(path=f"{SHOTS}/cat-nhieu-3-xong.png")
    # đếm / sửa tồn nhiều vị trí một lượt: mỗi vị trí số lượng riêng, vị trí trống bị bỏ qua
    aside.get_by_role("button", name="Xem", exact=True).click(); keeper.locator("rect[data-lane='PW-G-01-01-08']").nth(13).click(); aside.get_by_role("button", name="Sửa tồn", exact=True).click()
    keeper.locator("button", has_text="Hàng này còn hàng hóa khác").click(); expect(keeper.locator("#skuname")).to_be_visible(); keeper.fill("#skuname", "TG-KT01"); keeper.press("#skuname", "Enter")
    keeper.locator("aside input[type=checkbox]").check(); expect(keeper.locator("aside .qgrid .qrow")).to_have_count(14)
    keeper.locator("aside .qgrid input[aria-label='Số thùng/kiện lẻ 03']").fill("7"); keeper.locator("aside .qgrid input[aria-label='Số thùng/kiện lẻ 05']").fill("9")
    keeper.locator("aside .qgrid input[aria-label='Số thùng/kiện lẻ 06']").fill("1.5"); nxt(keeper); expect(keeper.locator("aside [role=alert]")).to_contain_text("Vị trí 06")
    keeper.locator("aside .qgrid input[aria-label='Số thùng/kiện lẻ 06']").fill(""); keeper.screenshot(path=f"{SHOTS}/dem-nhieu-1-nhap.png"); nxt(keeper)
    expect(keeper.locator("aside .counted")).to_have_count(2); expect(keeper.locator("aside .counted").first).to_contain_text("03"); keeper.screenshot(path=f"{SHOTS}/dem-nhieu-2-kiem-tra.png")
    keeper.once("dialog", lambda d: d.accept()); keeper.locator("aside button", has_text="Hủy, quét hàng khác").click()
    # đếm tồn theo tên hàng: chọn tên ra mã, sửa tên thì bỏ mã cũ, gõ mã thì hiện tên
    staff.goto(BASE + "/mobile/count"); scan("8000:PW-G-01-01-02")
    staff.fill("#skuname", "khan giay"); staff.locator(".hits button.item").first.click()
    expect(staff.locator(".product")).to_contain_text("TG-KG01"); expect(staff.locator(".product .pname")).to_have_text("Khăn giấy rút 3 lớp")
    staff.get_by_role("button", name="Đổi hàng khác").click(); expect(staff.locator(".product")).to_have_count(0)
    staff.fill("#skuname", "KHONG-CO"); expect(staff.get_by_text("Không thấy hàng nào khớp")).to_be_visible()
    staff.fill("#skuname", "khau trang tre em"); expect(staff.locator(".hits button.item")).to_have_count(1); staff.press("#skuname", "Enter")
    expect(staff.locator("#pallets")).to_be_disabled(); expect(staff.get_by_text("Mã này chưa có quy cách xếp pallet")).to_be_visible()
    at(staff, "02"); staff.fill("#loose", "3"); expect(staff.locator("#total")).to_have_text("3 thùng/kiện")
    assert staff.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang ở màn nhập hàng"
    staff.screenshot(path=f"{SHOTS}/dem-2-pw.png", full_page=True); nxt(staff)
    expect(staff.locator(".counted")).to_contain_text("Khẩu trang trẻ em"); expect(staff.locator(".counted")).to_contain_text("Không ghi lô")
    staff.screenshot(path=f"{SHOTS}/dem-khong-lo.png", full_page=True)
    staff.locator("button", has_text="Hàng này còn hàng hóa khác").click(); expect(staff.locator("#skuname")).to_be_visible()
    staff.locator("button", has_text="Quay lại, bỏ phần đang nhập").click(); expect(staff.locator(".counted")).to_have_count(1)
    assert staff.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang ở màn đếm"
    staff.screenshot(path=f"{SHOTS}/name-count.png", full_page=True)
    # điện thoại: tab Sơ đồ, và chọn hàng từ sơ đồ thay cho quét
    staff.goto(BASE + "/mobile/map"); expect(staff.locator(".zoom .m")).to_have_text("300%")
    staff.locator("rect[data-lane='PW-G-01-01-01']").nth(11).click()
    expect(staff.locator("aside tbody")).to_contain_text("KT-01"); expect(staff.locator("aside tbody")).not_to_contain_text("thùng/kiện")
    expect(staff.locator("aside").get_by_role("button", name="Sửa tồn")).to_have_count(0)
    staff.locator("aside").get_by_role("button", name="Chuyển hàng", exact=True).click(); expect(staff.locator("#mpallets")).to_be_visible()
    staff.screenshot(path=f"{SHOTS}/mobile-map.png", full_page=True)
    staff.goto(BASE + "/mobile/move"); staff.click("text=Chọn trên sơ đồ")
    dlg = staff.get_by_role("dialog"); khu = dlg.get_by_label("Khu vực cập nhật")
    khu.select_option("PL-E"); staff.wait_for_timeout(400); expect(dlg.locator("rect[data-lane^='PW-']")).to_have_count(0); assert dlg.locator("rect[data-lane^='PL-E-']").count() > 0
    assert dlg.locator("rect[data-lane^='PL-F-']").count() == 0; staff.screenshot(path=f"{SHOTS}/khu-pl-e.png")
    dlg.locator("[aria-label='Tìm hàng hoặc mã sản phẩm']").fill("PW-G-01-01-01"); expect(dlg.get_by_text("Không có trong khu đang chọn")).to_be_visible()
    # nhớ khu đã chọn khi mở lại
    dlg.get_by_role("button", name="Đóng").click(); staff.click("text=Chọn trên sơ đồ"); expect(khu).to_have_value("PL-E")
    khu.select_option("PW"); expect(dlg.locator("rect[data-lane^='PL-']")).to_have_count(0); staff.wait_for_timeout(400); expect(dlg.locator("rect[data-lane^='PW-']").first).to_be_attached(); staff.screenshot(path=f"{SHOTS}/khu-pw.png")
    khu.select_option("QT"); expect(dlg.locator("rect[data-area='QT-HOAN']")).to_have_count(1); expect(dlg.locator("rect[data-lane]")).to_have_count(0); staff.screenshot(path=f"{SHOTS}/khu-qt.png")
    khu.select_option("PW-G"); staff.wait_for_timeout(400); staff.screenshot(path=f"{SHOTS}/khu-pw-g.png")
    dlg.locator("[aria-label='Tìm hàng hoặc mã sản phẩm']").fill("PW-G-01-01-01")
    dlg.locator("rect[data-lane='PW-G-01-01-01']").nth(13).click(); expect(dlg.locator("svg.map circle.cell")).to_have_count(1); staff.screenshot(path=f"{SHOTS}/mobile-picker.png")
    dlg.get_by_role("button", name="Chọn PW-G-01-01-01-14").click(); expect(staff.locator("#mpallets")).to_be_visible(); expect(staff.get_by_role("dialog")).to_have_count(0)
    assert staff.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang khi chọn trên sơ đồ"
    staff.set_viewport_size({"width": 360, "height": 640}); staff.goto(BASE + "/mobile/move"); expect(staff.locator("#scan")).to_be_visible()
    assert staff.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang trên điện thoại nhỏ"
    staff.screenshot(path=f"{SHOTS}/pda-small.png")
    keeper.goto(BASE + "/office/map"); keeper.select_option("[aria-label='Kho']", "6000")
    # cài lên điện thoại: manifest, icon, service worker, điểm vào PDA, báo mất mạng
    m = json.load(urllib.request.urlopen(BASE + "/manifest.webmanifest"))
    assert m["start_url"] == "/mobile" and m["display"] == "standalone", m
    for i in m["icons"]: assert urllib.request.urlopen(BASE + i["src"]).headers["content-type"] == "image/png", i
    phone = page_for(b, viewport={"width": 390, "height": 760}, is_mobile=True, has_touch=True)
    phone.goto(BASE + "/login"); expect(phone.get_by_text("Cài ứng dụng lên màn hình chính")).to_be_visible()
    phone.get_by_text("Cài ứng dụng lên màn hình chính").click(); phone.screenshot(path=f"{SHOTS}/install-login.png", full_page=True)
    phone.evaluate("navigator.serviceWorker.ready.then(() => 1)"); phone.wait_for_function("!!navigator.serviceWorker.controller")
    # trình duyệt cho phép cài -> hiện nút, bấm thì gọi hộp thoại cài
    phone.evaluate("""() => { const e = new Event('beforeinstallprompt', {cancelable: true}); e.prompt = async () => { window.asked = true }; e.userChoice = Promise.resolve({outcome: 'accepted'}); window.dispatchEvent(e) }""")
    phone.get_by_role("button", name="Cài ứng dụng", exact=True).click(); phone.wait_for_function("window.asked === true")
    phone.context.set_offline(True); expect(phone.locator(".offline")).to_be_visible(); phone.screenshot(path=f"{SHOTS}/offline-bar.png")
    phone.reload(); expect(phone.get_by_role("heading", name="Mất mạng")).to_be_visible(); phone.screenshot(path=f"{SHOTS}/offline-page.png")
    phone.context.set_offline(False); expect(phone.locator("[name=emp]")).to_be_visible(); expect(phone.locator(".offline")).to_have_count(0)
    staff.goto(BASE + "/mobile"); staff.wait_for_url("**/mobile/count"); keeper.goto(BASE + "/mobile"); keeper.wait_for_url("**/mobile/map")
    # đợt kiểm kê: tạo theo dãy, giao việc, đếm trên điện thoại, đếm lại, duyệt, xuất Excel, chốt
    boss = page_for(b, viewport={"width": 1366, "height": 900})
    login(boss, "QT01", NEW)
    boss.goto(BASE + "/office/stocktake"); expect(boss.locator("h1")).to_contain_text("Đợt kiểm kê · Kho 8000")
    boss.fill("#stname", "Kiểm đếm đầu kỳ PL-G-02"); boss.locator("label.rack", has_text="PL-G-02").click()
    boss.screenshot(path=f"{SHOTS}/kk-tao-dot.png", full_page=True)
    boss.locator("button", has_text="Tạo đợt (1 dãy").click(); boss.wait_for_url(re.compile(r"stocktake\?id=\d+"))
    expect(boss.locator("h1")).to_contain_text("KK-"); url = boss.url
    total = int(boss.locator("[data-kpi='Chưa đếm'] .n").inner_text())
    first, second = [boss.locator("tbody tr").nth(i).get_attribute("data-lane") for i in (0, 1)]
    boss.locator("button", has_text="Chọn cả").click(); boss.select_option("[aria-label='Giao cho']", label="Nhân viên thử (NV01)")
    boss.locator("button", has_text=f"Giao {total} hàng").click(); expect(boss.locator("[role=status]")).to_contain_text(f"Đã giao {total} hàng")
    counter = page_for(b, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    login(counter, "NV01", NEW)
    counter.goto(BASE + "/mobile/count"); expect(counter.locator(".tasks h2")).to_contain_text(f"giao cho bạn {total}")
    counter.screenshot(path=f"{SHOTS}/kk-pda-viec.png")
    counter.locator(".task", has_text=first).click(); expect(counter.get_by_text(first, exact=True)).to_be_visible()
    pick(counter, "TG-KT01"); at(counter, "01"); counter.fill("#lot", "=KK1"); counter.fill("#loose", "7"); nxt(counter)
    counter.locator("button", has_text="Gửi phiếu").click(); expect(counter.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    expect(counter.locator(".tasks h2")).to_contain_text(f"còn {total - 1} hàng")
    counter.locator(".task", has_text=second).click(); counter.locator("button", has_text="Hàng này không có hàng hóa").click(); counter.screenshot(path=f"{SHOTS}/dem-o-trong.png", full_page=True); counter.locator("button", has_text="Đúng, hàng trống").click()
    expect(counter.locator(".tasks h2")).to_contain_text(f"còn {total - 2} hàng")
    assert counter.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang ở danh sách việc"
    boss.reload(); expect(boss.locator("[data-kpi='Chờ duyệt'] .n")).to_have_text("2")
    boss.locator(f"[aria-label='Lý do đếm lại {first}']").fill("kiểm tra lại lô"); boss.locator(f"tr[data-lane='{first}'] button", has_text="Đếm lại").click()
    expect(boss.locator("[data-kpi='Cần đếm lại'] .n")).to_have_text("1")
    counter.goto(BASE + "/mobile/count"); expect(counter.locator(".task").first).to_contain_text("Đếm lại: kiểm tra lại lô")
    counter.screenshot(path=f"{SHOTS}/kk-pda-dem-lai.png")
    counter.locator(".task").first.click(); pick(counter, "TG-KT01"); at(counter, "01"); counter.fill("#lot", "=KK1"); counter.fill("#loose", "8"); nxt(counter)
    counter.locator("button", has_text="Gửi phiếu").click(); expect(counter.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    boss.reload(); boss.locator(f"tr[data-lane='{first}'] button", has_text="Duyệt").click()
    expect(boss.locator("[role=status]")).to_contain_text(f"Đã duyệt hàng {first}")
    boss.locator(f"tr[data-lane='{second}'] button", has_text="Duyệt").click(); expect(boss.locator("[data-kpi='Đã duyệt'] .n")).to_have_text(f"2/{total}")
    boss.screenshot(path=f"{SHOTS}/kk-chi-tiet.png")
    with boss.expect_download() as dl: boss.click("text=Xuất Excel")
    x = f"{SHOTS}/kiem-ke.xlsx"; dl.value.save_as(x)
    import openpyxl
    wb = openpyxl.load_workbook(x)
    assert wb.sheetnames == ["Tổng hợp", "Chênh lệch", "Danh sách hàng"], wb.sheetnames
    diff = list(wb["Chênh lệch"].values); assert len(diff) == 2 and diff[1][0] == first and diff[1][4] == "=KK1" and diff[1][5:8] == (0, 8, 8), diff
    assert wb["Chênh lệch"]["E2"].data_type == "s", "số lô bắt đầu bằng = phải là chữ, không phải công thức"
    assert len(list(wb["Danh sách hàng"].values)) == total + 1
    boss.fill("[aria-label='Ghi chú chốt đợt']", "kết thúc thử"); boss.locator("button", has_text="Chốt đợt").click()
    expect(boss.locator("[role=status]")).to_contain_text("Đã chốt đợt")
    boss.goto(BASE + "/office/stocktake"); expect(boss.locator("tbody tr").first).to_contain_text("Đã chốt")
    boss.screenshot(path=f"{SHOTS}/kk-danh-sach.png", full_page=True)
    # đợt thứ hai trên hàng đã có tồn: báo hàng trống thì phải ra lệch và độ chính xác 0%
    boss.fill("#stname", "Kiểm lại PL-G-02"); boss.locator("label.rack", has_text="PL-G-02").click(); boss.locator("button", has_text="Tạo đợt (1 dãy").click()
    boss.wait_for_url(re.compile(r"stocktake\?id=\d+"))
    counter.goto(BASE + "/mobile/count"); counter.locator(".task", has_text="PL-G-02-01-01").click(); counter.locator("button", has_text="Hàng này không có hàng hóa").click(); counter.screenshot(path=f"{SHOTS}/dem-o-trong.png", full_page=True); counter.locator("button", has_text="Đúng, hàng trống").click()
    expect(counter.locator("[role=status]")).to_contain_text("Đã gửi KD-")
    boss.reload(); boss.locator("button", has_text="Hàng lệch (1)").click(); expect(boss.locator("tr[data-lane='PL-G-02-01-01']")).to_contain_text("Lệch")
    boss.screenshot(path=f"{SHOTS}/kk-o-lech.png")
    boss.locator("tr[data-lane='PL-G-02-01-01'] button", has_text="Duyệt").click(); expect(boss.locator("[data-kpi='Độ chính xác'] .n")).to_have_text("0%")
    boss.fill("[aria-label='Ghi chú chốt đợt']", "kết thúc thử"); boss.locator("button", has_text="Chốt đợt").click(); expect(boss.locator("[role=status]")).to_contain_text("Đã chốt đợt")
    boss.set_viewport_size({"width": 390, "height": 800}); boss.goto(url); expect(boss.locator("h1")).to_contain_text("KK-")
    assert boss.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang trang chi tiết đợt trên điện thoại"
    counter.goto(BASE + "/mobile/count"); expect(counter.locator("#scan")).to_be_visible(); expect(counter.locator(".tasks")).to_have_count(0)
    # khóa tài khoản -> phiên đang mở mất hiệu lực
    keeper.emulate_media(color_scheme="dark"); keeper.goto(BASE + "/office/map"); expect(keeper.locator("svg.map rect[data-lane]")).to_have_count(3296); keeper.screenshot(path=f"{SHOTS}/map-sg2-dark.png", full_page=True); keeper.emulate_media(color_scheme="light")
    anon = page_for(b, viewport={"width": 390, "height": 760}); anon.goto(BASE + "/login"); anon.screenshot(path=f"{SHOTS}/login.png")
    # nút Sáng/Tối ở góc trên bên phải: đổi màu, nhớ lựa chọn, không đè lên nội dung header
    bg = "getComputedStyle(document.body).backgroundColor"
    LIGHT, DARK = "rgb(245, 241, 234)", "rgb(28, 25, 23)"
    def toggle_ok(p):
        btn = p.locator("button.theme"); expect(btn).to_be_visible()
        r = btn.bounding_box(); w = p.evaluate("document.documentElement.clientWidth")
        assert r["y"] < 20 and w - (r["x"] + r["width"]) < 20 and r["height"] >= 44, r
        hit = p.evaluate("""() => { const t = document.querySelector('button.theme').getBoundingClientRect();
          return [...document.querySelectorAll('header a, header button, header select, header span, .login input, .login .hero')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top }).map(e => e.outerHTML.slice(0, 80)) }""")
        assert not hit, hit
        assert p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "tràn ngang"
    admin.goto(BASE + "/office/map"); expect(admin.locator("svg.map")).to_be_visible(); toggle_ok(admin)
    assert admin.evaluate(bg) == LIGHT
    admin.screenshot(path=f"{SHOTS}/theme-office-light.png")
    admin.click("button.theme"); assert admin.evaluate(bg) == DARK
    assert admin.evaluate("[...document.querySelectorAll('meta[name=theme-color]')].every(m => m.content === '#2A2623')")
    admin.screenshot(path=f"{SHOTS}/theme-office-dark.png")
    admin.emulate_media(media="print"); assert admin.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()") == "#2a2623"; admin.emulate_media(media="screen")
    admin.reload(); expect(admin.locator("svg.map")).to_be_visible(); assert admin.evaluate(bg) == DARK
    admin.locator("header nav a", has_text="Dữ liệu").click(); admin.wait_for_url("**/office/stock"); assert admin.evaluate(bg) == DARK
    admin.locator("header").screenshot(path=f"{SHOTS}/nav-nhom-du-lieu.png"); admin.goto(BASE + "/office/stocktake"); admin.locator("header").screenshot(path=f"{SHOTS}/nav-nhom-van-hanh.png"); expect(admin.locator("header nav.sub a.on")).to_have_text("Đợt kiểm kê")
    for width in (1024, 760):
        admin.set_viewport_size({"width": width, "height": 800}); toggle_ok(admin)
    admin.set_viewport_size({"width": 1366, "height": 850})
    admin.click("button.theme"); assert admin.evaluate(bg) == LIGHT
    # chưa bấm nút thì theo máy; đã bấm thì lựa chọn thắng cài đặt máy
    sys_p = page_for(b, viewport={"width": 360, "height": 640}, is_mobile=True, has_touch=True, color_scheme="dark")
    sys_p.goto(BASE + "/login"); assert sys_p.evaluate(bg) == DARK; toggle_ok(sys_p)
    sys_p.emulate_media(color_scheme="light"); sys_p.wait_for_function(f"{bg} === '{LIGHT}'")
    sys_p.click("button.theme"); sys_p.reload(); assert sys_p.evaluate(bg) == DARK; sys_p.screenshot(path=f"{SHOTS}/theme-login-dark.png")
    for width in (390, 360):
        staff.set_viewport_size({"width": width, "height": 760}); staff.goto(BASE + "/mobile/receive"); expect(staff.locator("#skuname")).to_be_visible(); toggle_ok(staff)
        staff.screenshot(path=f"{SHOTS}/theme-pda-light-{width}.png")
        staff.click("button.theme"); assert staff.evaluate(bg) == DARK; staff.screenshot(path=f"{SHOTS}/theme-pda-dark-{width}.png"); staff.click("button.theme")
    staff.goto(BASE + "/mobile/pl"); expect(staff.get_by_role("heading", name=re.compile("Vận hành khu PL"))).to_be_visible(); expect(staff.locator(".plkpi")).to_contain_text("Tỷ lệ lấp đầy khu PL")
    staff.locator("rect[data-bin='PL-E-01-01-05-01']").first.click(); expect(staff.locator("aside h2")).to_have_text("PL-E-01-01-05-01"); expect(staff.get_by_role("button", name="100%", exact=True)).to_be_enabled(); staff.screenshot(path=f"{SHOTS}/van-hanh-pl-pda.png", full_page=True)
    admin.goto(BASE + "/office/users"); admin.locator("tr", has_text="NV01").locator("button").click()
    admin.uncheck("text=Đang dùng >> input"); admin.click("button:text-is('Cập nhật')"); expect(admin.locator("tr", has_text="NV01")).to_contain_text("Đã khóa")
    staff.goto(BASE + "/mobile/count"); staff.wait_for_url("**/login")
    b.close()
assert not errors, errors
print("E2E ĐẠT. Ảnh ở", SHOTS)
