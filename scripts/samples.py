"""Generate local Office Viewer fixtures. See docs/samples.md for dependencies."""
import io
import os
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn
from docx.opc.constants import CONTENT_TYPE as CT, RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import Part
from docx.shared import Mm, Pt, RGBColor
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics, ttfonts
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[1] / "samples"
ROOT.mkdir(exist_ok=True)
FONT = os.environ.get("NOTO_SC", "/usr/local/share/fonts/WindowsFonts/NotoSansSC-VF.ttf")
INK = "172E4D"
SEA = "007970"
MUTED = "465E73"
BLUE = "EAF3F3"
DATA = [("东湖", 86, 9), ("南园", 124, 13), ("北站", 92, 14), ("西城", 68, 12)]


def chart():
    picture = Image.new("RGB", (1200, 370), "#EFF6F5")
    draw = ImageDraw.Draw(picture)
    f = ImageFont.truetype(FONT, 30)
    f.set_variation_by_axes([550])
    for i, (name, count, _) in enumerate(DATA):
        y = 36 + 82 * i
        draw.text((45, y), name, font=f, fill="#" + INK)
        x = 160 + 7 * count
        draw.rectangle((160, y + 3, x, y + 43), "#" + (SEA if i == 1 else "74AAA7"))
        draw.text((x + 18, y), str(count), font=f, fill="#" + INK)
    buffer = io.BytesIO()
    picture.save(buffer, "PNG")
    return buffer


def text(p, value, size=11, color=INK, bold=False):
    run = p.add_run(value)
    run.font.name = "Microsoft YaHei"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)
    return run


def document():
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Mm(210), Mm(297)
    s.left_margin = s.right_margin = Mm(23)
    s.top_margin, s.bottom_margin = Mm(22), Mm(23)
    s.footer_distance = Mm(13)
    p = s.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for label, key in [("第 ", "PAGE"), (" 页 / 共 ", "NUMPAGES")]:
        text(p, label, 10, MUTED)
        field = OxmlElement("w:fldSimple")
        field.set(qn("w:instr"), key)
        p._p.append(field)
    text(p, " 页", 10, MUTED)
    return d


def para(d, value, size=11, color=INK, bold=False, style=None):
    p = d.add_paragraph(style=style)
    p.paragraph_format.line_spacing = 1.45
    p.paragraph_format.space_after = Pt(9)
    p.paragraph_format.space_before = Pt(0)
    text(p, value, size, color, bold)
    return p


def heading(d, n, title, new_page=True):
    p = para(d, f"城市观察    /    现场记录                                           FIELD NOTES   0{n}", 10, SEA, True)
    if new_page:
        p.paragraph_format.page_break_before = True
    para(d, title, 23, INK, True, "Heading 1")


def table(d, rows):
    t = d.add_table(0, 4)
    t.style = "Table Grid"
    for i, row in enumerate(rows):
        for cell, value in zip(t.add_row().cells, row):
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(4)
            p.paragraph_format.space_after = Pt(4)
            text(p, str(value), 10, INK if i else "FFFFFF", i == 0)
            fill = OxmlElement("w:shd")
            fill.set(qn("w:fill"), SEA if i == 0 else BLUE if i % 2 else "FFFFFF")
            cell._tc.get_or_add_tcPr().append(fill)


def report():
    d = document()
    heading(d, 1, "城市绿道客流观察报告", False)
    para(d, "六月巡查简报   ·   2026 年度   ·   模拟数据", 11, MUTED)
    para(d, "四处入口在早晨一小时内共记录到 370 人次。南园入口客流最高，西城入口最低。检查人员建议优先复核南园的导向标识。")
    para(d, "01    各入口客流量", 14, SEA, True, "Heading 2")
    d.add_picture(chart(), width=Mm(161))
    para(d, "图 1    早高峰步行客流，单位为人次。", 9, MUTED)
    para(d, "02    现场检查记录", 14, SEA, True, "Heading 2")
    table(d, [("入口", "客流量", "座椅数", "标识状态")] +
          [(name, count, seats, "待复核" if i == 1 else "完好") for i, (name, count, seats) in enumerate(DATA)])
    heading(d, 2, "观察方法与核对步骤")
    para(d, "为保证各入口数据可比，四组记录员均在同一时间开始计数。算例仅用于演示文档排版。")
    for title, body in [
        ("01    记录时间", "早晨七点至八点，每十五分钟记录一次。只统计从街道进入绿道的行人。"),
        ("02    交叉检查", "对照原始记录和汇总表。四个入口共设座椅 48 张，南园入口设有 13 张。"),
        ("03    异常标记", "如遇逆行、折返或临时封路，记录发生时间并说明原因。保留原始数字，后续统一核对。"),
    ]:
        para(d, title, 14, SEA, True, "Heading 2")
        para(d, body).paragraph_format.first_line_indent = Pt(22)
    para(d, "复核要点", 14, SEA, True, "Heading 2")
    for item in ("核对四组时间戳。", "排除同一观察点的重复记录。", "标注未能辨认的入口编号。"):
        para(d, item, style="List Bullet")
    heading(d, 3, "复核结果与后续安排")
    para(d, "南园入口的指示牌被枝叶遮挡，建议在下一次检查时重新确认可见距离。其余三处入口均可从街道直接辨认。")
    para(d, "01    复核安排", 14, SEA, True, "Heading 2")
    table(d, [("日期", "地点", "核对项目", "记录组"), ("六月六日", "南园", "标识可见性", "第一组"),
              ("六月七日", "北站", "座椅数量", "第二组")])
    para(d, "")
    para(d, "02    样本边界", 14, SEA, True, "Heading 2")
    para(d, "观察仅覆盖工作日早晨一个小时，尚不足以估计全天客流。扩大样本时应分别记录周末和工作日的数据。")
    para(d, "记录结束    /    END OF REPORT", 10, MUTED, True)
    d.save(ROOT / "report.docx")


def complex_doc():
    d = document()
    text(d.sections[0].header.paragraphs[0], "城市观察    /    附录", 9, MUTED)
    heading(d, 1, "跨页表格与公式检查", False)
    para(d, "客流总量等于四个入口的记录之和。")
    d.add_paragraph()._p.append(parse_xml(
        '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">'
        '<m:r><m:t>N = 86 + 124 + 92 + 68 = 370</m:t></m:r></m:oMath>'))
    note = para(d, "以下为模拟记录")
    ref = OxmlElement("w:footnoteReference")
    ref.set(qn("w:id"), "1")
    note.add_run()._r.append(ref)
    xml = ('<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
           '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/><w:t>数值仅供版式检查。</w:t></w:r></w:p>'
           '</w:footnote></w:footnotes>')
    part = Part(PackURI("/word/footnotes.xml"), CT.WML_FOOTNOTES, xml.encode(), d.part.package)
    d.part.relate_to(part, RT.FOOTNOTES)
    table(d, [("序号", "入口", "客流", "座椅")] + [(i + 1, *DATA[i % 4]) for i in range(96)])
    d.add_section()
    heading(d, 2, "分节后的最后一页", False)
    para(d, "检查表格最后一行的序号是否为 96。")
    d.save(ROOT / "complex.docx")


def register_font():
    # Instantiate after subsetting to avoid processing the entire CJK font.
    f = TTFont(FONT)
    s = subset.Subsetter()
    s.populate(text=Path(__file__).read_text() + " /" + "".join(chr(i) for i in range(32, 127)))
    s.subset(f)
    if "fvar" in f:
        instantiateVariableFont(f, {"wght": 440}, inplace=True)
    buffer = io.BytesIO()
    f.save(buffer)
    buffer.seek(0)
    pdfmetrics.registerFont(ttfonts.TTFont("Chinese", buffer))


def pdf_line(c, x, y, value, size=10.5, color=INK, face="Chinese"):
    c.setFillColor("#" + color)
    c.setFont(face, size)
    c.drawString(x, y, value)


def paper():
    c = Canvas(str(ROOT / "paper.pdf"), pagesize=A4, invariant=True)
    c.setTitle("绿道步行客流观察")
    for i, title in enumerate(["绿道步行客流观察", "观测点与计数方法", "结果与局限"], 1):
        pdf_line(c, 52, 784, "城市观察    /    URBAN STUDIES", 10, SEA)
        pdf_line(c, 441, 784, f"2026.06     VOL.  0{i}", 10, SEA, "Helvetica-Bold")
        c.setStrokeColor("#" + SEA)
        c.line(52, 768, 543, 768)
        pdf_line(c, 52, 721, title, 24)
        pdf_line(c, 52, 697, "Pedestrian flow on urban greenways", 15, MUTED, "Helvetica")
        pdf_line(c, 52, 651, "摘要", 12, SEA)
        pdf_line(c, 92, 651, "我们在四处入口同步记录早晨一小时的步行客流，并检查各点的记录。南园入口", 11)
        pdf_line(c, 52, 631, "人数最多，占总客流的三分之一。下文介绍观测方法、结果和样本限制。全部数据均为模拟值。", 11)
        for col, (name, lines) in enumerate([
            ("样本与方法", ["四组记录员分别在东湖、南园、北站和西城", "入口观察行人。每隔十五分钟，记录员汇总", "该时段的人数，并核对手写记录。", "",
                       "到达时间早于七点的行人不计入本次观察。", "每个入口在同一时刻结束记录。", "",
                       "We counted arrivals at four entrances.", "Each session lasted one hour."]),
            ("计数结果", ["南园入口临近地铁站，记录到一百二十四人", "次。西城入口接近住宅区，早晨客流较低。", "单次记录无法解释不同入口的长期差异。", "",
                      "下图按入口绘制客流量。建议后续检查时也", "在周末重复相同的观测。", "",
                      "The combined count was 370.", "N = 86 + 124 + 92 + 68 = 370."]),
        ]):
            x = 52 + col * 257
            pdf_line(c, x, 579, f"0{i}.{col + 1}    {name}", 13, SEA)
            for row, content in enumerate(lines):
                pdf_line(c, x, 550 - 18 * row, content)
        c.setFillColor("#EFF6F5")
        c.rect(52, 180, 491, 186, fill=1, stroke=0)
        for j, (name, count, _) in enumerate(DATA):
            y = 328 - 39 * j
            pdf_line(c, 76, y, name)
            c.setFillColor("#" + (SEA if j == 1 else "74AAA7"))
            c.rect(125, y - 3, 2.8 * count, 15, fill=1, stroke=0)
            pdf_line(c, 136 + 2.8 * count, y, str(count), 11, INK, "Helvetica-Bold")
        pdf_line(c, 52, 155, f"图 {i}    四个入口的客流量比较，单位为人次。", 10, MUTED)
        c.line(52, 80, 543, 80)
        pdf_line(c, 52, 58, "FIELD NOTES     /     GREENWAYS", 9, SEA, "Helvetica-Bold")
        pdf_line(c, 501, 58, f"0{i}   /   03", 10, SEA)
        c.showPage()
    c.save()


def extras():
    c = Canvas(str(ROOT / "long.pdf"), pagesize=A4, invariant=True)
    for i in range(1, 121):
        pdf_line(c, 60, 735, f"城市观察    /    检查记录    {i:03d}", 20, SEA)
        pdf_line(c, 60, 675, f"Page {i} of 120    /    Station {i:03d}", 16)
        c.showPage()
    c.save()

    c = Canvas(str(ROOT / "encrypted.pdf"), pagesize=A4, encrypt="sample", invariant=True)
    pdf_line(c, 60, 735, "Encrypted test document", 16)
    c.showPage()
    c.save()

    # Produce image-only pages using textured paper, no text layer.
    rng = random.Random(412)
    c = Canvas(str(ROOT / "scan.pdf"), pagesize=A4, invariant=True)
    f = ImageFont.truetype(FONT, 42)
    f.set_variation_by_axes([500])
    width, height = 1280, 1810
    for page in range(1, 4):
        noise = rng.getrandbits(width * height * 8).to_bytes(width * height, "little")
        im = Image.frombytes("L", (width, height), noise).point(lambda p: 206 + p // 6)
        draw = ImageDraw.Draw(im)
        draw.text((108, 154), f"城市观察    /    扫描件    {page}", 32, font=f)
        draw.line((108, 250, 1160, 250), fill=45, width=3)
        for i in range(12):
            draw.text((108, 320 + i * 95), f"检查记录   {12 * (page - 1) + i + 1:02d}     仅图片，无文字层", 60, font=f)
        c.drawImage(ImageReader(im), 0, 0, *A4)
        c.showPage()
    c.save()
    assert (ROOT / "scan.pdf").stat().st_size > 4 * 1024 ** 2
    (ROOT / "corrupt.pdf").write_bytes(b"%PDF-1.7\ninvalid test document\n")
    (ROOT / "corrupt.docx").write_bytes(b"PK\x03\x04incomplete test document")


if __name__ == "__main__":
    report()
    complex_doc()
    register_font()
    paper()
    extras()
