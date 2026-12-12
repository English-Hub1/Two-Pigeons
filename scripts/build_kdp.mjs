import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const ROOT = process.cwd();
const MANUSCRIPT_PATH = path.join(ROOT, 'manuscript.txt');
const COVER_SRC_PATH = path.join(ROOT, 'Marketing cover.jpg');
const KDP_DIR = path.join(ROOT, 'Amazon KDP');
const EBOOK_DIR = path.join(KDP_DIR, 'eBook');
const PAPERBACK_DIR = path.join(KDP_DIR, 'paperback');

fs.mkdirSync(EBOOK_DIR, { recursive: true });
fs.mkdirSync(PAPERBACK_DIR, { recursive: true });

// Fonts (TrueType Liberation Serif & Sans — Unicode-safe, embedded in PDF)
const FONTS = {
  serif: '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
  serifItalic: '/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf',
  serifBold: '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  serifBoldItalic: '/usr/share/fonts/truetype/liberation/LiberationSerif-BoldItalic.ttf',
  sans: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  sansBold: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
};

const INCH = 72;
const TRIM_W = 6.0 * INCH; // 432 pt
const TRIM_H = 9.0 * INCH; // 648 pt

// Standard Amazon KDP 6 x 9 in mirrored margins (exceeds KDP minimums for up to 828 pages)
const MARGIN_INSIDE = 0.875 * INCH;  // 63 pt (gutter)
const MARGIN_OUTSIDE = 0.625 * INCH; // 45 pt
const MARGIN_TOP = 0.78 * INCH;      // 56.16 pt
const MARGIN_BOTTOM = 0.78 * INCH;   // 56.16 pt
const CONTENT_W = TRIM_W - MARGIN_INSIDE - MARGIN_OUTSIDE; // 324 pt (4.5 in)
const CONTENT_BOTTOM = TRIM_H - MARGIN_BOTTOM;

// Cream paper spine width multiplier (official Amazon KDP B&W Cream paper formula)
const SPINE_PER_PAGE_CREAM = 0.0025;
const SPINE_PER_PAGE_WHITE = 0.002252;
const BLEED_IN = 0.125;

// ---------------------------------------------------------------------------
// Parse manuscript.txt
// ---------------------------------------------------------------------------
function parseManuscript(raw) {
  const text = raw.replace(/\r\n/g, '\n');

  const cpStart = text.indexOf('COPYRIGHT AND DISCLAIMER NOTICE');
  const epStart = text.indexOf('EPIGRAPH');
  const tocStart = text.indexOf('TABLE OF CONTENTS');
  const tocEnd = text.indexOf('================================================================================', tocStart);
  const partOneStart = text.indexOf('\nPART ONE: INVISIBLE CITIES\n', tocEnd);
  const backStart = text.lastIndexOf('\nBACK MATTER\n');

  if (cpStart === -1 || epStart === -1 || partOneStart === -1 || backStart === -1) {
    throw new Error('Could not locate expected manuscript markers.');
  }

  const cleanBlock = (s) =>
    s
      .replace(/^=+$/gm, '')
      .replace(/^-+$/gm, '')
      .trim();

  const copyrightText = cleanBlock(
    text.slice(cpStart + 'COPYRIGHT AND DISCLAIMER NOTICE'.length, epStart)
  );
  const epigraphText = cleanBlock(
    text.slice(epStart + 'EPIGRAPH'.length, tocStart)
  );

  const bodyText = text.slice(partOneStart, backStart);
  const partRegex = /^(PART [A-Z]+: [^\n]+)/gm;
  const partMatches = [...bodyText.matchAll(partRegex)];

  const parts = [];
  for (let i = 0; i < partMatches.length; i++) {
    const fullPartTitle = partMatches[i][1].trim();
    const [partNumber, ...rest] = fullPartTitle.split(':');
    const partSubtitle = rest.join(':').trim();
    const pStart = partMatches[i].index;
    const pEnd = i + 1 < partMatches.length ? partMatches[i + 1].index : bodyText.length;
    const chunk = bodyText.slice(pStart, pEnd);

    const chRegex = /^(Chapter [A-Za-z-]+: [^\n]+)/gm;
    const chMatches = [...chunk.matchAll(chRegex)];
    const chapters = [];

    for (let j = 0; j < chMatches.length; j++) {
      const fullChTitle = chMatches[j][1].trim();
      const [chNum, ...chRest] = fullChTitle.split(':');
      const chName = chRest.join(':').trim();
      const cStart = chMatches[j].index + chMatches[j][0].length;
      const cEnd = j + 1 < chMatches.length ? chMatches[j + 1].index : chunk.length;

      let chRaw = chunk.slice(cStart, cEnd).trim();
      // Remove trailing "End of Chapter X" dividers and separator lines for clean print look
      chRaw = chRaw
        .replace(/=+\s*$/g, '')
        .replace(/\n---\s*\nEnd of Chapter [A-Za-z-]+\s*$/i, '')
        .replace(/\nEnd of Chapter [A-Za-z-]+\s*$/i, '')
        .trim();

      const blocks = chRaw
        .split(/\n\s*\n/)
        .map((b) => b.trim())
        .filter(Boolean);

      chapters.push({
        fullTitle: fullChTitle,
        label: chNum.trim(),
        title: chName,
        blocks,
      });
    }

    parts.push({
      fullTitle: fullPartTitle,
      label: partNumber.trim(),
      title: partSubtitle,
      chapters,
    });
  }

  const backText = text.slice(backStart);
  const bibHeading = 'CONSOLIDATED BIBLIOGRAPHY';
  const aboutHeading = 'ABOUT THE AUTHOR';
  const bibIdx = backText.indexOf(bibHeading);
  const aboutIdx = backText.indexOf(aboutHeading);

  const bibRaw = cleanBlock(backText.slice(bibIdx + bibHeading.length, aboutIdx));
  const aboutRaw = cleanBlock(backText.slice(aboutIdx + aboutHeading.length));

  return { copyrightText, epigraphText, parts, bibRaw, aboutRaw };
}

// Parse inline *italic* segments without dropping punctuation or unmatched asterisks
function parseInlineSegments(str) {
  const clean = str.replace(/\s*\n\s*/g, ' ').trim();
  const segments = [];
  const regex = /\*([^*]+)\*/g;
  let lastIdx = 0;
  let match;
  while ((match = regex.exec(clean)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: clean.slice(lastIdx, match.index), italic: false });
    }
    segments.push({ text: match[1], italic: true });
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < clean.length) {
    segments.push({ text: clean.slice(lastIdx), italic: false });
  }
  return segments.length ? segments : [{ text: clean, italic: false }];
}

// ---------------------------------------------------------------------------
// Interior PDF Renderer (two-pass for exact TOC page numbers)
// ---------------------------------------------------------------------------
function renderInteriorPDF(book, outputPath, tocPages = null) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [TRIM_W, TRIM_H],
      autoFirstPage: false,
      bufferPages: false,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      info: {
        Title: 'Two Pigeons',
        Author: 'Walusimbi Leon',
        Subject: 'Literary Fiction — First Edition (6 x 9 in Paperback Interior)',
        Creator: 'Two Pigeons Publishing Pipeline',
      },
      pdfVersion: '1.4',
    });

    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);
    stream.on('finish', () => resolve({ pageCount, recordedPages }));
    stream.on('error', reject);
    doc.on('error', reject);

    doc.registerFont('Serif', FONTS.serif);
    doc.registerFont('SerifItalic', FONTS.serifItalic);
    doc.registerFont('SerifBold', FONTS.serifBold);
    doc.registerFont('SerifBoldItalic', FONTS.serifBoldItalic);
    doc.registerFont('Sans', FONTS.sans);

    let pageCount = 0;
    const recordedPages = {};
    let curY = MARGIN_TOP;

    const getLeftX = (pNum) => (pNum % 2 === 1 ? MARGIN_INSIDE : MARGIN_OUTSIDE);

    function newPage({ header = false, folio = false, folioStyle = 'arabic' } = {}) {
      doc.addPage({
        size: [TRIM_W, TRIM_H],
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });
      pageCount += 1;
      const lx = getLeftX(pageCount);

      if (header) {
        const runningText = pageCount % 2 === 0 ? 'Walusimbi Leon' : 'Two Pigeons';
        doc
          .font('SerifItalic')
          .fontSize(8.2)
          .fillColor('#444444')
          .text(runningText, lx, 0.44 * INCH, {
            width: CONTENT_W,
            align: 'center',
            lineBreak: false,
          });
      }

      if (folio && folioStyle === 'arabic') {
        doc
          .font('Serif')
          .fontSize(8.8)
          .fillColor('#333333')
          .text(String(pageCount), lx, TRIM_H - 0.50 * INCH, {
            width: CONTENT_W,
            align: 'center',
            lineBreak: false,
          });
      }

      doc.fillColor('#111111');
      curY = MARGIN_TOP;
      return lx;
    }

    function ensureRecto(opts) {
      if (pageCount % 2 === 1) {
        newPage({ header: false, folio: false }); // blank verso
      }
      return newPage(opts);
    }

    // Measure height of a paragraph with inline italics by laying out words onto lines
    const BODY_SIZE = 10.0;
    const LINE_HEIGHT = 13.6;
    const INDENT = 17;

    function layoutParagraphLines(text, indentFirst, fontSize = BODY_SIZE, width = CONTENT_W) {
      const segments = parseInlineSegments(text);
      const tokens = [];
      for (const seg of segments) {
        const parts = seg.text.split(/(\s+)/).filter((t) => t.length > 0);
        for (const p of parts) {
          tokens.push({ text: p, italic: seg.italic, isSpace: /^\s+$/.test(p) });
        }
      }

      const lines = [];
      let currentTokens = [];
      let lineWidth = 0;
      let isFirst = true;

      const maxWidthForLine = () => width - (isFirst && indentFirst ? INDENT : 0);

      const measureToken = (tok) => {
        doc.font(tok.italic ? 'SerifItalic' : 'Serif').fontSize(fontSize);
        return doc.widthOfString(tok.text);
      };

      for (const tok of tokens) {
        if (tok.isSpace && currentTokens.length === 0) continue;
        const w = measureToken(tok);
        if (!tok.isSpace && currentTokens.length > 0 && lineWidth + w > maxWidthForLine()) {
          // trim trailing spaces
          while (currentTokens.length && currentTokens[currentTokens.length - 1].isSpace) {
            currentTokens.pop();
          }
          lines.push({ tokens: currentTokens, indented: isFirst && indentFirst, last: false });
          currentTokens = [];
          lineWidth = 0;
          isFirst = false;
        }
        if (tok.isSpace && currentTokens.length === 0) continue;
        currentTokens.push({ ...tok, width: w });
        lineWidth += w;
      }

      while (currentTokens.length && currentTokens[currentTokens.length - 1].isSpace) {
        currentTokens.pop();
      }
      if (currentTokens.length > 0) {
        lines.push({ tokens: currentTokens, indented: isFirst && indentFirst, last: true });
      }
      return lines;
    }

    function drawLine(line, startX, y, fontSize = BODY_SIZE, width = CONTENT_W, justify = true) {
      const xOffset = line.indented ? INDENT : 0;
      const availW = width - xOffset;

      const spaceIndices = [];
      let wordsW = 0;
      let naturalSpaceW = 0;
      for (let i = 0; i < line.tokens.length; i++) {
        const t = line.tokens[i];
        if (t.isSpace) {
          spaceIndices.push(i);
          naturalSpaceW += t.width;
        } else {
          wordsW += t.width;
        }
      }

      let extraPerSpace = 0;
      if (justify && !line.last && spaceIndices.length > 0) {
        const slack = availW - (wordsW + naturalSpaceW);
        if (slack > 0 && slack < availW * 0.28) {
          extraPerSpace = slack / spaceIndices.length;
        }
      }

      let x = startX + xOffset;
      for (const t of line.tokens) {
        if (t.isSpace) {
          x += t.width + extraPerSpace;
        } else {
          doc
            .font(t.italic ? 'SerifItalic' : 'Serif')
            .fontSize(fontSize)
            .fillColor('#111111')
            .text(t.text, x, y, { lineBreak: false });
          x += t.width;
        }
      }
    }

    function renderParagraph(text, { indent = true, fontSize = BODY_SIZE, lineHeight = LINE_HEIGHT, justify = true, spaceAfter = 0, headerOnBreak = true } = {}) {
      const lines = layoutParagraphLines(text, indent, fontSize, CONTENT_W);
      if (lines.length === 0) return;

      // Basic orphan guard: if only 1 line of a multi-line paragraph fits, push to next page
      const linesRemaining = Math.floor((CONTENT_BOTTOM - curY) / lineHeight);
      if (lines.length >= 2 && linesRemaining < 2) {
        newPage({ header: headerOnBreak, folio: true });
      }

      for (let i = 0; i < lines.length; i++) {
        // Basic widow guard: if 2 lines left and only 1 fits on current page, push last 2 lines together
        if (lines.length >= 4 && i === lines.length - 2) {
          const rem = Math.floor((CONTENT_BOTTOM - curY) / lineHeight);
          if (rem === 1) {
            newPage({ header: headerOnBreak, folio: true });
          }
        }
        if (curY + lineHeight > CONTENT_BOTTOM) {
          newPage({ header: headerOnBreak, folio: true });
        }
        const lx = getLeftX(pageCount);
        drawLine(lines[i], lx, curY, fontSize, CONTENT_W, justify);
        curY += lineHeight;
      }
      curY += spaceAfter;
    }

    function renderSceneBreak() {
      const needed = LINE_HEIGHT * 2.2;
      if (curY + needed + LINE_HEIGHT > CONTENT_BOTTOM) {
        newPage({ header: true, folio: true });
        return; // omit redundant scene ornament at very top of page
      }
      curY += LINE_HEIGHT * 0.7;
      const lx = getLeftX(pageCount);
      doc
        .font('Serif')
        .fontSize(10)
        .fillColor('#555555')
        .text('*    *    *', lx, curY, { width: CONTENT_W, align: 'center', lineBreak: false });
      curY += LINE_HEIGHT * 1.45;
      doc.fillColor('#111111');
    }

    // -----------------------------------------------------------------------
    // 1. Half-Title Page (Page 1, Recto) — NO Marketing cover inside!
    // -----------------------------------------------------------------------
    {
      const lx = newPage({ header: false, folio: false });
      doc
        .font('Serif')
        .fontSize(22)
        .fillColor('#111111')
        .text('TWO PIGEONS', lx, 2.75 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 2.2,
        });
    }

    // Page 2: Blank verso
    newPage({ header: false, folio: false });

    // -----------------------------------------------------------------------
    // 2. Full Title Page (Page 3, Recto)
    // -----------------------------------------------------------------------
    {
      const lx = newPage({ header: false, folio: false });
      doc
        .font('SerifBold')
        .fontSize(31)
        .fillColor('#111111')
        .text('TWO PIGEONS', lx, 2.35 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 2.4,
        });

      // Subtle decorative rule
      const ruleW = 72;
      const ruleX = lx + (CONTENT_W - ruleW) / 2;
      doc
        .moveTo(ruleX, 3.05 * INCH)
        .lineTo(ruleX + ruleW, 3.05 * INCH)
        .lineWidth(0.6)
        .strokeColor('#555555')
        .stroke();

      doc
        .font('SerifItalic')
        .fontSize(13)
        .fillColor('#333333')
        .text('A Novel', lx, 3.22 * INCH, { width: CONTENT_W, align: 'center' });

      doc
        .font('Serif')
        .fontSize(15)
        .fillColor('#111111')
        .text('WALUSIMBI LEON', lx, 4.35 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 2.0,
        });

      doc
        .font('Serif')
        .fontSize(9.5)
        .fillColor('#444444')
        .text('First Edition', lx, TRIM_H - 1.45 * INCH, { width: CONTENT_W, align: 'center' });
      doc
        .font('Serif')
        .fontSize(9)
        .fillColor('#555555')
        .text('Published by Walusimbi Leon', lx, TRIM_H - 1.24 * INCH, {
          width: CONTENT_W,
          align: 'center',
        });
    }

    // -----------------------------------------------------------------------
    // 3. Copyright Page (Page 4, Verso)
    // -----------------------------------------------------------------------
    {
      const lx = newPage({ header: false, folio: false });
      const blocks = book.copyrightText.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
      let y = 1.55 * INCH;
      for (const blk of blocks) {
        const lines = blk.split('\n').map((l) => l.trim());
        const isHeading =
          lines.length > 0 &&
          /^(NON-AFFILIATION|TRADEMARKS|THIRD-PARTY MATERIAL)/.test(lines[0]);
        if (isHeading) {
          doc
            .font('SerifBold')
            .fontSize(7.8)
            .fillColor('#222222')
            .text(lines[0], lx, y, { width: CONTENT_W, characterSpacing: 0.6 });
          y = doc.y + 2;
          const rest = lines.slice(1).join(' ');
          if (rest) {
            doc
              .font('Serif')
              .fontSize(8.2)
              .fillColor('#333333')
              .text(rest, lx, y, { width: CONTENT_W, lineGap: 2.2 });
            y = doc.y + 10;
          }
        } else {
          doc
            .font('Serif')
            .fontSize(8.4)
            .fillColor('#222222')
            .text(lines.join('\n'), lx, y, { width: CONTENT_W, lineGap: 2.2 });
          y = doc.y + 10;
        }
      }
    }

    // -----------------------------------------------------------------------
    // 4. Epigraph (Page 5, Recto) + Blank Verso (Page 6)
    // -----------------------------------------------------------------------
    {
      const lx = newPage({ header: false, folio: false });
      doc
        .font('SerifItalic')
        .fontSize(13)
        .fillColor('#222222')
        .text(book.epigraphText, lx, 3.45 * INCH, {
          width: CONTENT_W,
          align: 'center',
        });
    }
    newPage({ header: false, folio: false });

    // -----------------------------------------------------------------------
    // 5. Table of Contents (Starts Page 7, Recto — fits comfortably on 2 pages max)
    // -----------------------------------------------------------------------
    {
      const lx = newPage({ header: false, folio: false });
      doc
        .font('SerifBold')
        .fontSize(17)
        .fillColor('#111111')
        .text('CONTENTS', lx, 1.05 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 2.0,
        });

      const ruleW = 48;
      doc
        .moveTo(lx + (CONTENT_W - ruleW) / 2, 1.43 * INCH)
        .lineTo(lx + (CONTENT_W + ruleW) / 2, 1.43 * INCH)
        .lineWidth(0.5)
        .strokeColor('#666666')
        .stroke();

      let y = 1.72 * INCH;

      const writeTocRow = (label, pageNum, { bold = false, indent = 0, spaceBefore = 0, spaceAfter = 3 } = {}) => {
        y += spaceBefore;
        if (y > TRIM_H - 0.9 * INCH) {
          newPage({ header: false, folio: false });
          y = 1.0 * INCH;
        }
        const curLx = getLeftX(pageCount);
        const fontName = bold ? 'SerifBold' : 'Serif';
        const fontSize = bold ? 8.8 : 9.1;
        const pStr = pageNum != null ? String(pageNum) : '000';

        doc.font(fontName).fontSize(fontSize).fillColor(bold ? '#111111' : '#222222');
        const labelX = curLx + indent;
        const labelW = doc.widthOfString(label);
        const pW = doc.widthOfString(pStr);
        const rightEdge = curLx + CONTENT_W;

        doc.text(label, labelX, y, { lineBreak: false });
        doc.text(pStr, rightEdge - pW, y, { lineBreak: false });

        if (!bold) {
          const dotStart = labelX + labelW + 6;
          const dotEnd = rightEdge - pW - 6;
          if (dotEnd > dotStart + 10) {
            doc.font('Serif').fontSize(8.2).fillColor('#888888');
            const dotUnit = ' .';
            const dotW = doc.widthOfString(dotUnit);
            const count = Math.floor((dotEnd - dotStart) / dotW);
            doc.text(dotUnit.repeat(count), dotEnd - count * dotW, y + 0.3, { lineBreak: false });
          }
        }
        y += fontSize + spaceAfter + 1.8;
      };

      for (const part of book.parts) {
        writeTocRow(part.fullTitle, tocPages ? tocPages[part.fullTitle] : null, {
          bold: true,
          indent: 0,
          spaceBefore: 9,
          spaceAfter: 2.5,
        });
        for (const ch of part.chapters) {
          writeTocRow(ch.fullTitle, tocPages ? tocPages[ch.fullTitle] : null, {
            bold: false,
            indent: 14,
            spaceBefore: 0,
            spaceAfter: 1.8,
          });
        }
      }

      writeTocRow('Consolidated Bibliography', tocPages ? tocPages['Consolidated Bibliography'] : null, {
        bold: true,
        indent: 0,
        spaceBefore: 11,
        spaceAfter: 2.5,
      });
      writeTocRow('About the Author', tocPages ? tocPages['About the Author'] : null, {
        bold: true,
        indent: 0,
        spaceBefore: 4,
        spaceAfter: 2,
      });
    }

    // -----------------------------------------------------------------------
    // 6. Parts & Chapters
    // -----------------------------------------------------------------------
    for (const part of book.parts) {
      // Part half-title opens on a recto (odd) page for classic book craft
      const plx = ensureRecto({ header: false, folio: false });
      recordedPages[part.fullTitle] = pageCount;

      doc
        .font('Serif')
        .fontSize(10.5)
        .fillColor('#555555')
        .text(part.label.toUpperCase(), plx, 3.05 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 2.4,
        });

      const ruleW = 44;
      doc
        .moveTo(plx + (CONTENT_W - ruleW) / 2, 3.38 * INCH)
        .lineTo(plx + (CONTENT_W + ruleW) / 2, 3.38 * INCH)
        .lineWidth(0.5)
        .strokeColor('#666666')
        .stroke();

      doc
        .font('SerifBold')
        .fontSize(20)
        .fillColor('#111111')
        .text(part.title, plx, 3.60 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 1.2,
        });

      // Blank verso behind part divider so first chapter starts cleanly on recto
      newPage({ header: false, folio: false });

      for (const ch of part.chapters) {
        const clx = newPage({ header: false, folio: true });
        recordedPages[ch.fullTitle] = pageCount;

        doc
          .font('Serif')
          .fontSize(9.5)
          .fillColor('#555555')
          .text(ch.label.toUpperCase(), clx, 1.32 * INCH, {
            width: CONTENT_W,
            align: 'center',
            characterSpacing: 2.0,
          });

        doc
          .font('SerifBold')
          .fontSize(18.5)
          .fillColor('#111111')
          .text(ch.title, clx, 1.62 * INCH, {
            width: CONTENT_W,
            align: 'center',
          });

        const cRuleW = 38;
        doc
          .moveTo(clx + (CONTENT_W - cRuleW) / 2, 2.05 * INCH)
          .lineTo(clx + (CONTENT_W + cRuleW) / 2, 2.05 * INCH)
          .lineWidth(0.5)
          .strokeColor('#777777')
          .stroke();

        curY = 2.38 * INCH;

        let afterBreak = true;
        for (const blk of ch.blocks) {
          if (/^-{3,}$/.test(blk)) {
            renderSceneBreak();
            afterBreak = true;
          } else {
            renderParagraph(blk, { indent: !afterBreak });
            afterBreak = false;
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // 7. Consolidated Bibliography
    // -----------------------------------------------------------------------
    {
      const blx = ensureRecto({ header: false, folio: true });
      recordedPages['Consolidated Bibliography'] = pageCount;

      doc
        .font('SerifBold')
        .fontSize(16)
        .fillColor('#111111')
        .text('CONSOLIDATED BIBLIOGRAPHY', blx, 1.15 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 1.5,
        });

      const bRuleW = 48;
      doc
        .moveTo(blx + (CONTENT_W - bRuleW) / 2, 1.52 * INCH)
        .lineTo(blx + (CONTENT_W + bRuleW) / 2, 1.52 * INCH)
        .lineWidth(0.5)
        .strokeColor('#777777')
        .stroke();

      curY = 1.82 * INCH;

      // Split intro, numbered items (1..18), and trailing note
      const bibLines = book.bibRaw.split('\n');
      const items = [];
      let current = '';
      for (const rawLine of bibLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          if (current) {
            items.push(current.trim());
            current = '';
          }
          continue;
        }
        if (/^\d+\.\s+/.test(trimmed) || /^Note:/i.test(trimmed)) {
          if (current) items.push(current.trim());
          current = trimmed;
        } else {
          current += ' ' + trimmed;
        }
      }
      if (current) items.push(current.trim());

      for (const item of items) {
        const isNumbered = /^\d+\.\s+/.test(item);
        const fontSize = 8.9;
        const lineHeight = 12.2;
        if (isNumbered) {
          const hang = 18;
          doc.font('Serif').fontSize(fontSize);
          const match = item.match(/^(\d+\.)\s+(.*)$/);
          const numStr = match[1];
          const bodyStr = match[2];
          const lines = layoutParagraphLines(bodyStr, false, fontSize, CONTENT_W - hang);
          if (curY + lines.length * lineHeight > CONTENT_BOTTOM) {
            newPage({ header: false, folio: true });
          }
          const lx = getLeftX(pageCount);
          doc.font('Serif').fontSize(fontSize).fillColor('#222222').text(numStr, lx, curY, { lineBreak: false });
          for (const ln of lines) {
            drawLine(ln, lx + hang, curY, fontSize, CONTENT_W - hang, false);
            curY += lineHeight;
          }
          curY += 5;
        } else {
          renderParagraph(item, {
            indent: false,
            fontSize: 9.0,
            lineHeight: 12.6,
            justify: false,
            spaceAfter: 9,
            headerOnBreak: false,
          });
        }
      }
    }

    // -----------------------------------------------------------------------
    // 8. About the Author
    // -----------------------------------------------------------------------
    {
      const alx = ensureRecto({ header: false, folio: true });
      recordedPages['About the Author'] = pageCount;

      doc
        .font('SerifBold')
        .fontSize(16.5)
        .fillColor('#111111')
        .text('ABOUT THE AUTHOR', alx, 1.55 * INCH, {
          width: CONTENT_W,
          align: 'center',
          characterSpacing: 1.8,
        });

      const aRuleW = 48;
      doc
        .moveTo(alx + (CONTENT_W - aRuleW) / 2, 1.92 * INCH)
        .lineTo(alx + (CONTENT_W + aRuleW) / 2, 1.92 * INCH)
        .lineWidth(0.5)
        .strokeColor('#777777')
        .stroke();

      curY = 2.30 * INCH;
      const aboutBlocks = book.aboutRaw.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
      for (let i = 0; i < aboutBlocks.length; i++) {
        const blk = aboutBlocks[i];
        if (i < 2) {
          renderParagraph(blk, {
            indent: false,
            fontSize: 10.0,
            lineHeight: 14.5,
            justify: true,
            spaceAfter: 11,
            headerOnBreak: false,
          });
        } else {
          const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
          curY += 6;
          for (let li = 0; li < lines.length; li++) {
            const lx = getLeftX(pageCount);
            const isName = i === 2 && li === 0;
            doc
              .font(isName ? 'SerifBold' : 'Serif')
              .fontSize(isName ? 11.2 : 9.4)
              .fillColor(isName ? '#111111' : '#333333')
              .text(lines[li], lx, curY, { width: CONTENT_W, align: 'left' });
            curY = doc.y + 3.5;
          }
          curY += 6;
        }
      }
    }

    // Pad to even page count so printed double-sided sheet count matches PDF page count exactly
    if (pageCount % 2 === 1) {
      newPage({ header: false, folio: false });
    }

    doc.end();
  });
}

// ---------------------------------------------------------------------------
// Cover Drawing Helpers (shared for full-wrap PDF & individual JPG panels)
// ---------------------------------------------------------------------------
function drawTwilightBackground(doc, x, y, w, h) {
  const grad = doc.linearGradient(x, y, x, y + h);
  grad.stop(0.0, '#17233b');
  grad.stop(0.34, '#24314a');
  grad.stop(0.56, '#4c4654');
  grad.stop(0.66, '#7b5d52');
  grad.stop(0.73, '#2b2535');
  grad.stop(0.84, '#111624');
  grad.stop(1.0, '#0a0d16');
  doc.save();
  doc.rect(x, y, w, h).fill(grad);

  // Subtle dark overlay for back/spine crisp readability
  doc.rect(x, y, w, h).fillOpacity(0.26).fill('#0d1424');
  doc.fillOpacity(1);
  doc.restore();
}

function drawBackCoverContent(doc, trimX, trimY, trimW, trimH) {
  const padX = 0.62 * INCH;
  const colW = trimW - padX * 2;
  const cx = trimX + padX;

  // Title & Author on Back Cover (explicitly requested by user)
  doc
    .font('SerifBold')
    .fontSize(21)
    .fillColor('#ede2be')
    .text('TWO PIGEONS', cx, trimY + 0.66 * INCH, {
      width: colW,
      align: 'center',
      characterSpacing: 2.6,
    });

  doc
    .font('Serif')
    .fontSize(9.5)
    .fillColor('#d8d0ba')
    .text('WALUSIMBI LEON', cx, trimY + 1.07 * INCH, {
      width: colW,
      align: 'center',
      characterSpacing: 2.8,
    });

  // Thin gold hairline rule
  const rW = 68;
  doc
    .moveTo(trimX + (trimW - rW) / 2, trimY + 1.38 * INCH)
    .lineTo(trimX + (trimW + rW) / 2, trimY + 1.38 * INCH)
    .lineWidth(0.75)
    .strokeColor('#d6c289')
    .stroke();

  // Pull quote
  doc
    .font('SerifItalic')
    .fontSize(13.5)
    .fillColor('#f4ebd0')
    .text('“Not all cages have bars.”', cx, trimY + 1.66 * INCH, {
      width: colW,
      align: 'center',
    });

  // Back cover blurb
  const blurbParas = [
    'Before dawn every morning, Elena rides the 4:47 bus down Flamingo Road to clean twelve hundred rooms at the Meridian—moving through marble penthouses and crystal corridors designed to make her invisible. Across the same glittering casino floor, Ruby balances a heavy cocktail tray through six years of late shifts, keeping a pair of faded pink ballet shoes locked in the back of her closet and a shoebox full of pigeon drawings hidden beneath her bed.',
    'Everything shifts the afternoon Elena discovers a single cocktail napkin left beside an empty champagne bottle in the sixty-second-floor penthouse. Drawn in careful blue ink are two pigeons perched side by side on a wire—the only real things left in a city built on illusion.',
    'From whispered lunches in a humming break room and notes slipped through metal locker vents to a downtown theater marquee missing two letters and an eleven-room courtyard motel painted white and blue, Two Pigeons is an intimate, luminous novel about working-class survival, quiet courage, and what it takes to stop passing through your own life.',
  ];

  let y = trimY + 2.22 * INCH;
  for (const para of blurbParas) {
    doc
      .font('Serif')
      .fontSize(10.0)
      .fillColor('#f2efe8')
      .text(para, cx, y, {
        width: colW,
        align: 'left',
        lineGap: 3.6,
      });
    y = doc.y + 11;
  }

  // Short author bio tucked safely above the bottom barcode zone (ends well above y = 7.2 in)
  doc
    .moveTo(cx, y + 6)
    .lineTo(cx + 42, y + 6)
    .lineWidth(0.6)
    .strokeColor('#d6c289')
    .stroke();

  doc
    .font('SerifBold')
    .fontSize(8.2)
    .fillColor('#ede2be')
    .text('ABOUT THE AUTHOR', cx, y + 18, {
      width: colW,
      characterSpacing: 1.4,
    });

  doc
    .font('Serif')
    .fontSize(8.3)
    .fillColor('#e4dfd4')
    .text(
      'Walusimbi Leon is a software developer, self-publishing author of more than ten books across multiple genres, and the founder of SGSS.',
      cx,
      doc.y + 4,
      {
        width: colW,
        lineGap: 2.6,
      }
    );

  // Bottom-LEFT metadata ONLY (bottom-RIGHT 2.35" x 1.65" is left 100% BLANK for Amazon KDP barcode!)
  const leftMetaW = 2.65 * INCH;
  const metaY = trimY + trimH - 1.32 * INCH;

  doc
    .font('SansBold')
    .fontSize(7.2)
    .fillColor('#e6d7a8')
    .text('LITERARY FICTION  ·  FIRST EDITION', cx, metaY, {
      width: leftMetaW,
      characterSpacing: 0.7,
    });

  doc
    .font('Serif')
    .fontSize(7.4)
    .fillColor('#c8c4bc')
    .text('Published by Walusimbi Leon\namazon.com/author/walusimbileon\nLicense: CC BY-ND 4.0', cx, doc.y + 5, {
      width: leftMetaW,
      lineGap: 2.2,
    });

  doc
    .font('SerifItalic')
    .fontSize(6.6)
    .fillColor('#a8a59f')
    .text(
      'Independent work of fiction. Not affiliated with or endorsed by any person or establishment mentioned.',
      cx,
      doc.y + 6,
      {
        width: leftMetaW,
        lineGap: 1.8,
      }
    );

  // NOTE: Intentionally leaving the entire bottom-right quadrant
  // (trimX + 3.55" to trimX + 6.00", trimY + 7.25" to trimY + 9.00")
  // completely clean and empty for Amazon KDP's automatic ISBN barcode.
}

function drawSpineContent(doc, spineX, trimY, spineW, trimH) {
  // Hairline fold-adjacent ambient shading for crispness (very subtle, stays well inside spine)
  doc.save();
  doc
    .rect(spineX, trimY - 0.15 * INCH, spineW, trimH + 0.30 * INCH)
    .fillOpacity(0.18)
    .fill('#090e1a');
  doc.fillOpacity(1);

  // Rotate 90 deg clockwise around spine center (standard US / Amazon KDP top-to-bottom spine orientation)
  const centerX = spineX + spineW / 2;
  const centerY = trimY + trimH / 2;
  doc.translate(centerX, centerY);
  doc.rotate(90);

  // Scale font cleanly to fit spine width with ample KDP safety margin (at least 0.0625" each side)
  const spineIn = spineW / INCH;
  const titleFontSize = Math.min(18, Math.max(11, spineIn * 16.5));
  const authorFontSize = Math.min(11, Math.max(8, spineIn * 10.2));

  const spanW = trimH - 1.5 * INCH; // 7.5 in usable length inside top/bottom margins

  doc
    .font('SerifBold')
    .fontSize(titleFontSize)
    .fillColor('#ede2be')
    .text('TWO PIGEONS', -spanW / 2, -titleFontSize * 0.42, {
      width: spanW * 0.62,
      align: 'left',
      characterSpacing: 2.4,
      lineBreak: false,
    });

  doc
    .font('Serif')
    .fontSize(authorFontSize)
    .fillColor('#e4dfd4')
    .text('WALUSIMBI LEON', spanW / 2 - spanW * 0.40, -authorFontSize * 0.40, {
      width: spanW * 0.40,
      align: 'right',
      characterSpacing: 2.0,
      lineBreak: false,
    });

  doc.restore();
}

function drawFrontCoverImage(doc, x, y, w, h) {
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.image(COVER_SRC_PATH, x, y, {
    cover: [w, h],
    align: 'center',
    valign: 'center',
  });
  doc.restore();
}

function renderSinglePDF(wPt, hPt, outPath, drawFn, title) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [wPt, hPt],
      autoFirstPage: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      info: { Title: title, Author: 'Walusimbi Leon' },
      pdfVersion: '1.4',
    });
    const stream = fs.createWriteStream(outPath);
    doc.pipe(stream);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.on('error', reject);

    doc.registerFont('Serif', FONTS.serif);
    doc.registerFont('SerifItalic', FONTS.serifItalic);
    doc.registerFont('SerifBold', FONTS.serifBold);
    doc.registerFont('SansBold', FONTS.sansBold);

    drawFn(doc);
    doc.end();
  });
}

// ---------------------------------------------------------------------------
// Main Execution
// ---------------------------------------------------------------------------
async function main() {
  const raw = fs.readFileSync(MANUSCRIPT_PATH, 'utf8');
  const book = parseManuscript(raw);

  const interiorPath = path.join(PAPERBACK_DIR, 'Two Pigeons.pdf');
  const tmpPass1 = path.join(PAPERBACK_DIR, '.tmp_pass1.pdf');

  console.log('Pass 1: measuring interior layout & TOC page numbers...');
  const p1 = await renderInteriorPDF(book, tmpPass1, null);
  console.log(`Pass 1 complete: ${p1.pageCount} pages`);

  console.log('Pass 2: generating final Two Pigeons.pdf with verified TOC page numbers...');
  const p2 = await renderInteriorPDF(book, interiorPath, p1.recordedPages);
  fs.unlinkSync(tmpPass1);

  if (p1.pageCount !== p2.pageCount) {
    console.log(`Page count adjusted (${p1.pageCount} -> ${p2.pageCount}), running Pass 3...`);
    await renderInteriorPDF(book, interiorPath, p2.recordedPages);
  }

  const finalPageCount = p2.pageCount;
  if (finalPageCount >= 828) {
    throw new Error(`Interior PDF has ${finalPageCount} pages, which exceeds KDP max of 828 pages!`);
  }

  const spineCreamIn = Number((finalPageCount * SPINE_PER_PAGE_CREAM).toFixed(4));
  const spineWhiteIn = Number((finalPageCount * SPINE_PER_PAGE_WHITE).toFixed(4));
  const totalWrapWIn = Number((BLEED_IN + 6.0 + spineCreamIn + 6.0 + BLEED_IN).toFixed(4));
  const totalWrapHIn = Number((BLEED_IN + 9.0 + BLEED_IN).toFixed(4));

  const bleedPt = BLEED_IN * INCH;
  const spinePt = spineCreamIn * INCH;
  const wrapWPt = totalWrapWIn * INCH;
  const wrapHPt = totalWrapHIn * INCH;

  const fullWrapPath = path.join(PAPERBACK_DIR, 'Two Pigeons Full Wrap Cover.pdf');
  await renderSinglePDF(
    wrapWPt,
    wrapHPt,
    fullWrapPath,
    (doc) => {
      // Back + Spine shared seamless twilight backdrop (with bleed)
      drawTwilightBackground(doc, 0, 0, bleedPt + TRIM_W + spinePt + 2, wrapHPt);
      // Front cover artwork filling exact bleed-extended front panel
      drawFrontCoverImage(doc, bleedPt + TRIM_W + spinePt, 0, TRIM_W + bleedPt, wrapHPt);
      // Soft gradient blend feather along the 4pt front/spine hinge edge
      const hingeX = bleedPt + TRIM_W + spinePt;
      const feather = doc.linearGradient(hingeX - 4, 0, hingeX + 4, 0);
      feather.stop(0, '#141d31');
      feather.stop(1, '#141d31');
      doc.save().rect(hingeX - 1.5, 0, 3, wrapHPt).fillOpacity(0.22).fill(feather).fillOpacity(1).restore();

      // Back cover typography & metadata (barcode bottom-right intentionally blank)
      drawBackCoverContent(doc, bleedPt, bleedPt, TRIM_W, TRIM_H);
      // Spine title & author rotated top-to-bottom (US / KDP standard)
      drawSpineContent(doc, bleedPt + TRIM_W, bleedPt, spinePt, TRIM_H);
    },
    'Two Pigeons — Paperback Full Wrap Cover'
  );

  // Also generate temporary trimmed panel PDFs so Ghostscript can emit exact 300 DPI JPGs
  await renderSinglePDF(
    TRIM_W,
    TRIM_H,
    path.join(PAPERBACK_DIR, '.tmp_front.pdf'),
    (doc) => drawFrontCoverImage(doc, 0, 0, TRIM_W, TRIM_H),
    'Two Pigeons — Paperback Front Cover'
  );
  await renderSinglePDF(
    spinePt,
    TRIM_H,
    path.join(PAPERBACK_DIR, '.tmp_spine.pdf'),
    (doc) => {
      drawTwilightBackground(doc, 0, 0, spinePt, TRIM_H);
      drawSpineContent(doc, 0, 0, spinePt, TRIM_H);
    },
    'Two Pigeons — Paperback Spine'
  );
  await renderSinglePDF(
    TRIM_W,
    TRIM_H,
    path.join(PAPERBACK_DIR, '.tmp_back.pdf'),
    (doc) => {
      drawTwilightBackground(doc, 0, 0, TRIM_W, TRIM_H);
      drawBackCoverContent(doc, 0, 0, TRIM_W, TRIM_H);
    },
    'Two Pigeons — Paperback Back Cover'
  );

  // Copy Marketing cover.jpg into Amazon KDP/eBook/
  fs.copyFileSync(COVER_SRC_PATH, path.join(EBOOK_DIR, 'Marketing cover.jpg'));

  // Emit JSON summary for metadata generation & verification
  const summary = {
    pageCount: finalPageCount,
    trimWidthIn: 6.0,
    trimHeightIn: 9.0,
    marginInsideIn: 0.875,
    marginOutsideIn: 0.625,
    marginTopIn: 0.78,
    marginBottomIn: 0.78,
    bleedIn: BLEED_IN,
    paperType: 'Cream paper (Black & White interior)',
    spineWidthCreamIn: spineCreamIn,
    spineWidthWhiteIn: spineWhiteIn,
    fullWrapWidthIn: totalWrapWIn,
    fullWrapHeightIn: totalWrapHIn,
    fullWrapWidthPx300: Math.round(totalWrapWIn * 300),
    fullWrapHeightPx300: Math.round(totalWrapHIn * 300),
    tocPages: p2.recordedPages,
  };
  fs.writeFileSync(path.join(KDP_DIR, '.kdp_specs.json'), JSON.stringify(summary, null, 2));
  console.log('SPECS:', JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
