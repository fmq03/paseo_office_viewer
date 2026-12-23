"""Build three original greenway briefing slides. See docs/samples.md."""
from datetime import datetime
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Pt

SAMPLES = Path(__file__).resolve().parents[1] / "samples"
NAVY, SEA, MUTED, WHITE = "172E4D", "007970", "465E73", "FFFFFF"
MINT, LIGHT, GOLD = "92E5D1", "EFF6F5", "FFCE72"
DATA = [("东湖", "86", "9", "完好"), ("南园", "124", "13", "待复核"),
        ("北站", "92", "14", "完好"), ("西城", "68", "12", "完好")]
FONT = "Microsoft YaHei"


def paint(fill, color):
    fill.solid()
    fill.fore_color.rgb = RGBColor.from_string(color)


def shape(slide, x, y, w, h, color, oval=False):
    kind = MSO_SHAPE.OVAL if oval else MSO_SHAPE.RECTANGLE
    item = slide.shapes.add_shape(kind, Pt(x), Pt(y), Pt(w), Pt(h))
    item.line.fill.background()
    paint(item.fill, color)


def label(frame, value, size, color, bold=False):
    frame.clear()
    frame.word_wrap = False
    frame.auto_size = None
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    frame.vertical_anchor = MSO_ANCHOR.MIDDLE
    para = frame.paragraphs[0]
    para.alignment = PP_ALIGN.LEFT
    para.space_before = para.space_after = Pt(0)
    run = para.add_run()
    run.text = value
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)
    ea = OxmlElement("a:ea")
    ea.set("typeface", FONT)
    run._r.get_or_add_rPr().append(ea)


def text(slide, x, y, width, value, size=16, color=NAVY, bold=False):
    box = slide.shapes.add_textbox(Pt(x), Pt(y), Pt(width), Pt(size * 1.55))
    label(box.text_frame, value, size, color, bold)


def new_slide(deck, number):
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    cover = number == 1
    paint(slide.background.fill, NAVY if cover else WHITE)
    accent = MINT if cover else SEA
    text(slide, 52, 30, 400, "FIELD NOTES    /    城市观察", 13, accent, True)
    text(slide, 844, 30, 80, f"0{number}   /   03", 13, accent, True)
    shape(slide, 52, 64, 856, 1.5, accent)
    text(slide, 52, 489, 670, "绿道步行客流研究     ·     六月巡查简报     ·     模拟数据", 12,
         MINT if cover else MUTED)
    text(slide, 848, 489, 72, "2026.06", 12, accent, True)
    return slide


def cover(deck):
    slide = new_slide(deck, 1)
    text(slide, 50, 128, 509, "城市绿道客流观察", 47, WHITE, True)
    text(slide, 54, 224, 477, "早高峰计数与入口标识检查", 22, MINT)
    text(slide, 48, 294, 223, "370", 83, WHITE, True)
    text(slide, 256, 350, 214, "人次", 25, MINT, True)
    text(slide, 54, 422, 455, "四处入口合计    ·    07:00 – 08:00", 16, WHITE)
    # A schematic path built entirely from PowerPoint shapes.
    shape(slide, 536, 110, 372, 340, SEA)
    text(slide, 562, 129, 290, "入口位置示意", 14, WHITE, True)
    for segment in [(594, 318, 6, 74), (594, 316, 118, 6), (706, 228, 6, 94),
                    (706, 228, 140, 6), (840, 170, 6, 64)]:
        shape(slide, *segment, MINT)
    for x, y, name, dx in [(597, 391, "西城", 19), (709, 319, "南园", 20),
                           (709, 231, "东湖", -58), (843, 173, "北站", -60)]:
        accent = GOLD if name == "南园" else WHITE
        shape(slide, x - 10, y - 10, 20, 20, accent, True)
        shape(slide, x - 5, y - 5, 10, 10, SEA, True)
        text(slide, x + dx, y - 13, 75, name, 16, accent, True)


def chart(deck):
    slide = new_slide(deck, 2)
    text(slide, 52, 84, 840, "四处入口的客流量", 32, NAVY, True)
    text(slide, 52, 145, 850, "南园入口记录到 124 人次，约占总客流的三分之一。", 18, SEA)
    # Reuse the same original embedded chart for cross-format comparison.
    with ZipFile(SAMPLES / "report.docx") as document:
        image = BytesIO(document.read("word/media/image1.png"))
    slide.shapes.add_picture(image, Pt(52), Pt(186), width=Pt(856))
    text(slide, 52, 458, 835, "图 1    各入口早高峰步行客流，单位为人次。检查时段为早晨七点至八点。", 13, MUTED)


def table(deck):
    slide = new_slide(deck, 3)
    text(slide, 52, 84, 845, "现场检查记录", 32, NAVY, True)
    text(slide, 52, 145, 850, "南园指示牌有枝叶遮挡，下次巡查时需复核可见距离。", 18, SEA)
    grid = slide.shapes.add_table(5, 4, Pt(52), Pt(190), Pt(856), Pt(245)).table
    grid.horz_banding = False
    for i, row in enumerate([("入口", "客流量（人次）", "座椅数（张）", "标识状态")] + DATA):
        for j, value in enumerate(row):
            cell = grid.cell(i, j)
            flag = value == "待复核"
            paint(cell.fill, SEA if i == 0 else "FFF0D1" if flag else LIGHT if i % 2 else WHITE)
            label(cell.text_frame, value, 16, WHITE if not i else "904E00" if flag else NAVY, not i or flag)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.margin_left = Pt(16)
    text(slide, 52, 453, 843, "本次只覆盖工作日早高峰。建议补充周末数据后，再评估全天客流。", 14, MUTED)


def main():
    deck = Presentation()
    deck.slide_width, deck.slide_height = Pt(960), Pt(540)
    deck.core_properties.author = "Office Viewer"
    deck.core_properties.title = "城市绿道客流观察"
    deck.core_properties.created = deck.core_properties.modified = datetime(2026, 6, 1)
    for render in (cover, chart, table):
        render(deck)
    # Use stable ZIP timestamps to make regenerating this fixture reproducible.
    raw = BytesIO()
    deck.save(raw)
    with ZipFile(raw) as source, ZipFile(SAMPLES / "briefing.pptx", "w", ZIP_DEFLATED) as target:
        for info in source.infolist():
            info.date_time = (2026, 6, 1, 0, 0, 0)
            target.writestr(info, source.read(info))
    (SAMPLES / "corrupt.pptx").write_bytes((SAMPLES / "briefing.pptx").read_bytes()[:28])


if __name__ == "__main__":
    main()
