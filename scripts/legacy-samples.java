// Standalone fixture generator. Use Java 11+ with poi-scratchpad and poi-ooxml
// 5.4.1 and their runtime dependencies. Run from the repository root with
// java -Djava.awt.headless=true -cp 'jars/*' scripts/legacy-samples.java
//DEPS org.apache.poi:poi-scratchpad:5.4.1
//DEPS org.apache.poi:poi-ooxml:5.4.1
import java.awt.Color;
import java.awt.Dimension;
import java.awt.geom.Rectangle2D;
import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.time.Instant;
import java.util.*;
import java.util.zip.*;
import org.apache.poi.hpsf.ClassIDPredefined;
import org.apache.poi.hslf.usermodel.*;
import org.apache.poi.hssf.usermodel.HSSFWorkbook;
import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.hwpf.usermodel.TableIterator;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.sl.usermodel.ShapeType;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

class LegacySamples {
    static final Path OUT = Paths.get("samples");
    static final Instant CREATED = Instant.parse("2026-05-04T00:00:00Z");
    static final Color INK = new Color(0x183553), TEAL = new Color(0x007972);
    static final String[] ITEMS = {"指示牌", "休息椅", "照明灯"};
    static final int[] COUNT = {12, 8, 16}, COST = {80, 250, 135};

    static void text(HSLFSlide slide, int x, int y, int w, String text, int size, Color ink) {
        HSLFTextBox box = slide.createTextBox();
        box.setAnchor(new Rectangle2D.Double(x, y, w, size * 2 + 12));
        HSLFTextRun run = box.setText(text);
        run.setFontFamily("Microsoft YaHei");
        run.setFontSize((double)size);
        run.setBold(size >= 24);
        run.setFontColor(ink);
    }

    static void rect(HSLFSlide slide, int x, int y, int w, int h, Color color) {
        HSLFAutoShape bar = new HSLFAutoShape(ShapeType.RECT);
        bar.setAnchor(new Rectangle2D.Double(x, y, w, h));
        bar.setFillColor(color);
        bar.setLineColor(null);
        slide.addShape(bar);
    }

    static void presentation() throws IOException {
        try (HSLFSlideShow deck = new HSLFSlideShow()) {
            deck.setPageSize(new Dimension(800, 450));
            deck.getSlideShowImpl().getCurrentUserAtom().setLastEditUsername("Office Viewer");
            for (int page = 1; page <= 2; page++) {
                HSLFSlide slide = deck.createSlide();
                rect(slide, 44, 35, 5, 25, TEAL);
                text(slide, 58, 33, 430, "城市绿道    /    设施更新计划", 15, TEAL);
                text(slide, 677, 33, 100, "0" + page + " / 02", 15, TEAL);
                text(slide, 42, 87, 670, page == 1 ? "三项设施共需 5,120 元" : "验收前的现场检查", 34, INK);
                for (int i = 0; i < 3; i++) {
                    int y = 173 + 67*i, amount = COUNT[i] * COST[i];
                    text(slide, 42, y, 125, ITEMS[i], 20, INK);
                    if (page == 1) {
                        rect(slide, 175, y+7, amount / 5, 22, i == 2 ? TEAL : new Color(0x85BAB4));
                        text(slide, 181 + amount / 5, y, 133, amount + " 元", 18, INK);
                    } else {
                        String[] tasks = {"核对入口名称和方向箭头。", "确认座椅稳固，保持通道畅通。", "日落后逐盏检查照明范围。"};
                        text(slide, 175, y, 537, tasks[i], 20, INK);
                    }
                }
                text(slide, 42, 389, 710, page == 1 ? "检查预算时，请对照工作表中的数量和单价。" : "现场记录按日期归档。", 15, TEAL);
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            deck.write(bytes);
            // Only retain the two PowerPoint data streams. Do not ship template
            // property sets or stale bytes from the OLE container.
            try (POIFSFileSystem source = new POIFSFileSystem(new ByteArrayInputStream(bytes.toByteArray()));
                 POIFSFileSystem clean = new POIFSFileSystem();
                 OutputStream file = Files.newOutputStream(OUT.resolve("legacy.ppt"))) {
                clean.getRoot().setStorageClsid(ClassIDPredefined.POWERPOINT_V8.getClassID());
                for (String stream : List.of("PowerPoint Document","Current User"))
                    clean.createDocument(source.createDocumentInputStream(stream), stream);
                clean.writeFilesystem(file);
            }
        }
    }

    static CellStyle style(Workbook book, String format, boolean heading) {
        CellStyle style = book.createCellStyle();
        if (heading) {
            Font font = book.createFont();
            font.setBold(true);
            font.setColor(IndexedColors.WHITE.getIndex());
            style.setFont(font);
            style.setFillForegroundColor(IndexedColors.TEAL.getIndex());
            style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            style.setAlignment(HorizontalAlignment.CENTER);
        }
        if (format != null) style.setDataFormat(book.createDataFormat().getFormat(format));
        return style;
    }

    static void spreadsheet(boolean binary) throws IOException {
        try (Workbook book = binary ? new HSSFWorkbook() : new XSSFWorkbook()) {
            CellStyle heading = style(book,null,true);
            CellStyle money = style(book,"#,##0.00",false);
            CellStyle date = style(book,"yyyy-mm-dd",false);
            for (int s = 0; s < 2; s++) {
                Sheet sheet = book.createSheet(s == 0 ? "项目预算" : "执行记录");
                sheet.addMergedRegion(new CellRangeAddress(0,0,0,3));
                Row title = sheet.createRow(0);
                title.setHeightInPoints(31);
                title.createCell(0).setCellValue("城市绿道 · " + sheet.getSheetName());
                title.getCell(0).setCellStyle(heading);
                Row header = sheet.createRow(1);
                header.setHeightInPoints(24);
                String[] labels = s == 0 ? new String[]{"设施","数量","单价（元）","金额（元）"}
                                          : new String[]{"检查日期","设施","数量","检查状态"};
                for (int i = 0; i < 4; i++) {
                    sheet.setColumnWidth(i, 19 * 256);
                    Cell c = header.createCell(i);
                    c.setCellValue(labels[i]);
                    c.setCellStyle(heading);
                }
                for (int i = 0; i < 3; i++) {
                    Row r = sheet.createRow(2+i);
                    r.setHeightInPoints(22);
                    if (s == 0) {
                        r.createCell(0).setCellValue(ITEMS[i]);
                        r.createCell(1).setCellValue(COUNT[i]);
                        r.createCell(2).setCellValue(COST[i]);
                        r.getCell(2).setCellStyle(money);
                        r.createCell(3).setCellFormula("B"+(i+3)+"*C"+(i+3));
                        r.getCell(3).setCellStyle(money);
                    } else {
                        r.createCell(0).setCellValue(LocalDate.of(2026,5,4+i));
                        r.getCell(0).setCellStyle(date);
                        r.createCell(1).setCellValue(ITEMS[i]);
                        r.createCell(2).setCellValue(COUNT[i]);
                        r.createCell(3).setCellValue(i == 2 ? "待复核" : "已完成");
                    }
                }
                if (s == 0) {
                    Row footer = sheet.createRow(5);
                    footer.createCell(0).setCellValue("合计");
                    footer.createCell(3).setCellFormula("SUM(D3:D5)");
                    footer.getCell(3).setCellStyle(money);
                }
            }
            book.getCreationHelper().createFormulaEvaluator().evaluateAll();
            if (book.getSheetAt(0).getRow(5).getCell(3).getNumericCellValue() != 5120)
                throw new IOException("Wrong cached total");
            if (binary) {
                try (OutputStream file = Files.newOutputStream(OUT.resolve("budget.xls"))) {
                    book.write(file);
                }
            } else {
                ((XSSFWorkbook)book).getProperties().getCoreProperties().setCreated(Optional.of(Date.from(CREATED)));
                // POI stamps ZIP entries at write time. Keep fixture timestamps stable.
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                book.write(bytes);
                try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(bytes.toByteArray()));
                     ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(OUT.resolve("budget.xlsx")))) {
                    for (ZipEntry e; (e = in.getNextEntry()) != null;) {
                        ZipEntry entry = new ZipEntry(e.getName());
                        entry.setTime(CREATED.toEpochMilli());
                        out.putNextEntry(entry);
                        in.transferTo(out);
                        out.closeEntry();
                    }
                }
            }
        }
    }

    static ByteBuffer buffer(int len) {
        return ByteBuffer.allocate(len).order(ByteOrder.LITTLE_ENDIAN);
    }

    static void words(ByteBuffer b, int... values) {
        for (int value : values) b.putShort((short)value);
    }

    // A compact Word 97 fixture. HWPF reads DOC files but cannot start one from
    // scratch. Build one Unicode piece, one section, one style and two formatting
    // pages directly in the MS-DOC streams. No donor document or template.
    static void field(ByteBuffer word, int index, int start, int len) {
        word.putInt(154 + 8*index, start).putInt(158 + 8*index, len);
    }

    static void fkp(ByteBuffer word, int page, int[] offsets, int[] styles, int stride) {
        int start = page * 512;
        word.position(start);
        for (int fc : offsets) word.putInt(fc);
        for (int style : styles) {
            word.put((byte)(style / 2));
            word.position(word.position()+stride-1);
        }
        word.put(start+511, (byte)styles.length);
    }

    static byte[] picture() throws IOException {
        var image = new java.awt.image.BufferedImage(800,172,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(new Color(0xEFF6F5));
        g.fillRect(0,0,800,172);
        g.setFont(new java.awt.Font("SansSerif",java.awt.Font.BOLD,22));
        for (int i = 0; i<3; i++) {
            int amount = COUNT[i] * COST[i];
            g.setColor(i == 2 ? TEAL : new Color(0x85BAB4));
            g.fillRect(24, 24+46*i, amount*3/10,32);
            g.setColor(INK);
            g.drawString(Integer.toString(amount), 36+amount*3/10,48+46*i);
        }
        g.dispose();
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(image,"png",png);
        // PICF, OfficeArtSpContainer with a picture frame, then a PNG BLIP.
        ByteBuffer pic = buffer(68+38+25+png.size());
        pic.putInt(pic.capacity());
        words(pic,68,100);
        pic.position(28);
        words(pic,8000,1720,1000,1000);
        pic.position(68);
        words(pic,15,0xf004); pic.putInt(30);
        words(pic,0x4b2,0xf00a); pic.putInt(8).putInt(1025).putInt(0xa00);
        words(pic,0x13,0xf00b); pic.putInt(6); words(pic,0x4104); pic.putInt(1);
        words(pic,0x6e00,0xf01e); pic.putInt(17+png.size());
        pic.putLong(1).putLong(0).put((byte)255).put(png.toByteArray());
        return pic.array();
    }

    static void document() throws IOException {
        String[] lines = {
            "城市绿道设施更新简报\r",
            "检查入口指示牌、休息椅与照明灯，三项设施共需 5,120 元。\r",
            "设施\007","金额（元）\007","\007",
            "指示牌\007","960\007","\007",
            "休息椅\007","2000\007","\007",
            "照明灯\007","2160\007","\007",
            "图 1   各项预算金额，顺序同上表。\r","\001\r",
            "复核时，请对照预算表检查数量与单价。\r"
        };
        ByteBuffer word = buffer(4096), table = buffer(4096);
        word.position(1024);
        int[] offsets = new int[lines.length+1], styles = new int[lines.length];
        for (int i=0; i<lines.length; i++) {
            offsets[i]=word.position();
            word.put(lines[i].getBytes(StandardCharsets.UTF_16LE));
            styles[i]=lines[i].equals("\007") ? 400 : lines[i].endsWith("\007") ? 364 : 326;
        }
        int end = word.position(), chars = (end-1024)/2;
        offsets[lines.length] = end;
        word.position(0);
        words(word,0xa5ec,0xc1,0,0x804,0,0x5208,0xbf);
        word.putInt(24,1024).putInt(28,end).putShort(32,(short)14);
        word.putShort(60,(short)0x804).putShort(62,(short)22);
        word.putInt(64,4096).putInt(76,chars).putShort(152,(short)93);
        // Normal paragraph style and the default font.
        words(table,18,15,10,1,15,15,0,0,0,0);
        words(table,32,0,0xfff1,2,32,0,6);
        table.put("Normal\0".getBytes(StandardCharsets.UTF_16LE));
        words(table,2,0,0);
        field(word,0,0,82); field(word,1,0,82);
        table.position(96); words(table,1,0);
        byte[] font = "Microsoft YaHei\0".getBytes(StandardCharsets.UTF_16LE);
        table.put((byte)(39+font.length)).put((byte)0x26);
        words(table,400); table.put((byte)134);
        table.position(140); table.put(font);
        field(word,15,96,44+font.length);
        field(word,31,640,500); // DOP97
        field(word,6,180,20);
        table.putInt(184,chars).putInt(190,-1);
        field(word,33,200,21); // CLX
        table.position(200);
        table.put((byte)2).putInt(16).putInt(0).putInt(chars);
        words(table,0); table.putInt(1024); words(table,0);
        table.position(224);
        for (int page = 6; page <= 7; page++) {
            field(word,page+6,table.position(),12);
            table.putInt(1024).putInt(end).putInt(page);
        }
        // CHPX runs: title, body, picture and trailing text.
        fkp(word,6,new int[]{1024,offsets[1],offsets[15],offsets[15]+2,end},new int[]{64,96,128,96},1);
        word.position(6*512+64);
        word.put((byte)7); words(word,0x4a43,44,0x0835); word.put((byte)1);
        word.position(6*512+96);
        word.put((byte)4); words(word,0x4a43,24);
        word.position(6*512+128);
        word.put((byte)9); words(word,0x6a03,0,0,0x0855); word.put((byte)1);
        // PAPX runs share three property sets: text, table cell and row end.
        fkp(word,7,offsets,styles,13);
        word.position(7*512+326);
        word.put((byte)0).put((byte)3); words(word,0,0xa414,180);
        word.position(7*512+364);
        word.put((byte)6); words(word,0,0x2416); word.put((byte)1); words(word,0x6649,1,0);
        word.position(7*512+400);
        word.put((byte)33); words(word,0,0x2416); word.put((byte)1); words(word,0x6649,1,0,0x2417);
        word.put((byte)1); words(word,0xd608,48); word.put((byte)2); words(word,0,4000,8000);
        for (int cell=0; cell<2; cell++) {
            words(word,0,4000);
            for (int i=0; i<4; i++) word.putInt(0x00000104);
        }
        try (POIFSFileSystem fs = new POIFSFileSystem();
             OutputStream file = Files.newOutputStream(OUT.resolve("legacy.doc"))) {
            fs.getRoot().setStorageClsid(ClassIDPredefined.WORD_V8.getClassID());
            fs.createDocument(new ByteArrayInputStream(word.array()), "WordDocument");
            fs.createDocument(new ByteArrayInputStream(table.array()), "1Table");
            fs.createDocument(new ByteArrayInputStream(picture()), "Data");
            fs.writeFilesystem(file);
        }
        try (HWPFDocument doc = new HWPFDocument(Files.newInputStream(OUT.resolve("legacy.doc")))) {
            TableIterator tables = new TableIterator(doc.getRange());
            if (!doc.getRange().text().equals(String.join("", lines)) ||
                !tables.hasNext() || tables.next().numRows() != 4 ||
                doc.getPicturesTable().getAllPictures().size() != 1)
                throw new IOException("Missing Word text, rows or picture");
        }
    }

    public static void main(String[] args) throws Exception {
        System.setProperty("user.name", "OfficeViewer");
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
        Files.createDirectories(OUT);
        document();
        presentation();
        spreadsheet(true);
        spreadsheet(false);
    }
}
