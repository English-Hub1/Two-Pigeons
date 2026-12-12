#!/usr/bin/env python3
"""Build a valid, Amazon KDP-ready EPUB 3 (+ EPUB 2 NCX) for Two Pigeons."""

import html
import os
import re
import uuid
import zipfile
from datetime import datetime, timezone

ROOT = os.getcwd()
MANUSCRIPT_PATH = os.path.join(ROOT, "manuscript.txt")
COVER_PATH = os.path.join(ROOT, "Marketing cover.jpg")
OUT_EPUB = os.path.join(ROOT, "Amazon KDP", "eBook", "Two Pigeons.epub")

os.makedirs(os.path.dirname(OUT_EPUB), exist_ok=True)


def clean_block(s: str) -> str:
    s = re.sub(r"^=+$", "", s, flags=re.MULTILINE)
    s = re.sub(r"^-+$", "", s, flags=re.MULTILINE)
    return s.strip()


def format_inline(text: str) -> str:
    collapsed = re.sub(r"\s*\n\s*", " ", text).strip()
    escaped = html.escape(collapsed, quote=False)
    escaped = re.sub(r"\*([^*]+)\*", r"<em>\1</em>", escaped)
    return escaped


def parse_manuscript(raw: str):
    text = raw.replace("\r\n", "\n")
    cp_start = text.index("COPYRIGHT AND DISCLAIMER NOTICE")
    ep_start = text.index("EPIGRAPH")
    toc_start = text.index("TABLE OF CONTENTS")
    toc_end = text.index("=" * 80, toc_start)
    part_one_start = text.index("\nPART ONE: INVISIBLE CITIES\n", toc_end)
    back_start = text.rindex("\nBACK MATTER\n")

    copyright_text = clean_block(
        text[cp_start + len("COPYRIGHT AND DISCLAIMER NOTICE") : ep_start]
    )
    epigraph_text = clean_block(text[ep_start + len("EPIGRAPH") : toc_start])

    body_text = text[part_one_start:back_start]
    part_matches = list(re.finditer(r"^(PART [A-Z]+: [^\n]+)", body_text, re.MULTILINE))
    parts = []
    ch_global = 0

    for i, pm in enumerate(part_matches):
        full_part = pm.group(1).strip()
        p_label, p_title = [x.strip() for x in full_part.split(":", 1)]
        p_start = pm.start()
        p_end = part_matches[i + 1].start() if i + 1 < len(part_matches) else len(body_text)
        chunk = body_text[p_start:p_end]

        ch_matches = list(re.finditer(r"^(Chapter [A-Za-z-]+: [^\n]+)", chunk, re.MULTILINE))
        chapters = []
        for j, cm in enumerate(ch_matches):
            ch_global += 1
            full_ch = cm.group(1).strip()
            c_label, c_title = [x.strip() for x in full_ch.split(":", 1)]
            c_start = cm.end()
            c_end = ch_matches[j + 1].start() if j + 1 < len(ch_matches) else len(chunk)
            ch_raw = chunk[c_start:c_end].strip()
            ch_raw = re.sub(r"=+\s*$", "", ch_raw)
            ch_raw = re.sub(
                r"\n---\s*\nEnd of Chapter [A-Za-z-]+\s*$", "", ch_raw, flags=re.IGNORECASE
            )
            ch_raw = re.sub(
                r"\nEnd of Chapter [A-Za-z-]+\s*$", "", ch_raw, flags=re.IGNORECASE
            ).strip()

            blocks = [b.strip() for b in re.split(r"\n\s*\n", ch_raw) if b.strip()]
            chapters.append(
                {
                    "num": ch_global,
                    "href": f"chapter_{ch_global:02d}.xhtml",
                    "id": f"ch{ch_global:02d}",
                    "full_title": full_ch,
                    "label": c_label,
                    "title": c_title,
                    "blocks": blocks,
                }
            )

        parts.append(
            {
                "num": i + 1,
                "href": f"part_{i + 1}.xhtml",
                "id": f"part{i + 1}",
                "full_title": full_part,
                "label": p_label,
                "title": p_title,
                "chapters": chapters,
            }
        )

    back_text = text[back_start:]
    bib_idx = back_text.index("CONSOLIDATED BIBLIOGRAPHY")
    about_idx = back_text.index("ABOUT THE AUTHOR")
    bib_raw = clean_block(back_text[bib_idx + len("CONSOLIDATED BIBLIOGRAPHY") : about_idx])
    about_raw = clean_block(back_text[about_idx + len("ABOUT THE AUTHOR") :])

    return copyright_text, epigraph_text, parts, bib_raw, about_raw


def xhtml_doc(title: str, body: str, epub_type: str = "", extra_head: str = "") -> str:
    type_attr = f' epub:type="{epub_type}"' if epub_type else ""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<!DOCTYPE html>\n"
        '<html xmlns="http://www.w3.org/1999/xhtml" '
        'xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">\n'
        "<head>\n"
        '  <meta charset="UTF-8"/>\n'
        f"  <title>{html.escape(title)}</title>\n"
        '  <link rel="stylesheet" type="text/css" href="style.css"/>\n'
        f"{extra_head}"
        "</head>\n"
        f"<body{type_attr}>\n"
        f"{body}\n"
        "</body>\n"
        "</html>\n"
    )


STYLE_CSS = """@charset "UTF-8";

body {
  font-family: Georgia, "Liberation Serif", "Times New Roman", serif;
  line-height: 1.55;
  margin: 0 5%;
  padding: 0;
}

h1, h2, h3 {
  font-weight: bold;
  text-align: center;
  line-height: 1.25;
  page-break-after: avoid;
  break-after: avoid;
}

p {
  margin: 0;
  text-indent: 1.4em;
  text-align: justify;
  widows: 2;
  orphans: 2;
}

p.first, p.no-indent {
  text-indent: 0;
}

p.scene-break {
  text-indent: 0;
  text-align: center;
  margin: 1.4em 0;
  letter-spacing: 0.45em;
}

.title-page {
  text-align: center;
  margin-top: 22%;
}

.title-page h1 {
  font-size: 2.2em;
  letter-spacing: 0.14em;
  margin-bottom: 0.4em;
}

.title-page .subtitle {
  font-style: italic;
  font-size: 1.15em;
  text-indent: 0;
  text-align: center;
  margin: 0.8em 0 2.4em 0;
}

.title-page .author {
  font-size: 1.25em;
  letter-spacing: 0.14em;
  text-indent: 0;
  text-align: center;
  margin-bottom: 4em;
}

.title-page .edition {
  font-size: 0.9em;
  text-indent: 0;
  text-align: center;
  margin-top: 0.4em;
}

.rule {
  width: 3.5em;
  border: 0;
  border-top: 1px solid currentColor;
  opacity: 0.45;
  margin: 1em auto;
}

.copyright p {
  font-size: 0.85em;
  line-height: 1.45;
  text-indent: 0;
  text-align: left;
  margin-bottom: 0.9em;
}

.copyright h2 {
  font-size: 0.82em;
  letter-spacing: 0.08em;
  text-align: left;
  margin: 1.3em 0 0.25em 0;
}

.epigraph {
  margin-top: 34%;
  text-align: center;
  font-style: italic;
  font-size: 1.15em;
  text-indent: 0;
}

.part-page {
  margin-top: 30%;
  text-align: center;
}

.part-label {
  font-size: 0.9em;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  text-indent: 0;
  text-align: center;
  margin-bottom: 0.5em;
}

.part-title {
  font-size: 1.75em;
  letter-spacing: 0.06em;
  margin-top: 0.5em;
}

.chapter-header {
  margin: 12% 0 2em 0;
  text-align: center;
  page-break-after: avoid;
  break-after: avoid;
}

.chapter-label {
  font-size: 0.85em;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  text-indent: 0;
  text-align: center;
  margin-bottom: 0.45em;
}

.chapter-title {
  font-size: 1.55em;
  margin: 0;
}

nav#toc ol, .toc-list ol {
  list-style-type: none;
  padding-left: 0;
  margin: 0.3em 0 0.8em 0;
}

nav#toc ol ol, .toc-list ol ol {
  padding-left: 1.4em;
}

nav#toc li, .toc-list li {
  margin: 0.32em 0;
  font-size: 0.95em;
}

nav#toc a, .toc-list a {
  text-decoration: none;
  color: inherit;
}

.toc-part {
  font-weight: bold;
  margin-top: 0.9em;
}

.bib-entry {
  font-size: 0.9em;
  line-height: 1.45;
  text-align: left;
  padding-left: 1.6em;
  text-indent: -1.6em;
  margin-bottom: 0.55em;
}

.bib-note {
  font-size: 0.88em;
  font-style: italic;
  text-align: left;
  text-indent: 0;
  margin-top: 1.2em;
}

.about-body {
  text-indent: 0;
  margin-bottom: 1em;
}

.about-sig {
  text-indent: 0;
  text-align: left;
  margin-top: 1.4em;
  line-height: 1.65;
}

body.cover-body {
  margin: 0;
  padding: 0;
  text-align: center;
}

div.cover-wrap {
  height: 100vh;
  width: 100vw;
  margin: 0;
  padding: 0;
  text-align: center;
}
"""


def linkify(line: str) -> str:
    esc = html.escape(line)
    url_map = [
        ("amazon.com/author/walusimbileon", "https://amazon.com/author/walusimbileon"),
        ("github.com/Walusimbi-Leon", "https://github.com/Walusimbi-Leon"),
        ("linkedin.com/in/walusimbileon", "https://linkedin.com/in/walusimbileon"),
        ("discord.gg/sRdgEJmDwp", "https://discord.gg/sRdgEJmDwp"),
        ("https://creativecommons.org/licenses/by-nd/4.0/", "https://creativecommons.org/licenses/by-nd/4.0/"),
    ]
    for display, href in url_map:
        esc = esc.replace(display, f'<a href="{href}">{display}</a>')
    return esc


def build_epub():
    with open(MANUSCRIPT_PATH, "r", encoding="utf-8") as f:
        raw = f.read()

    copyright_text, epigraph_text, parts, bib_raw, about_raw = parse_manuscript(raw)
    book_uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, "walusimbileon.two-pigeons.first-edition.2026"))
    modified = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    files = {}
    files["OEBPS/style.css"] = STYLE_CSS

    # Cover page with embedded Marketing cover
    cover_body = (
        '<div class="cover-wrap">\n'
        '  <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        'version="1.1" width="100%" height="100%" viewBox="0 0 896 1200" '
        'preserveAspectRatio="xMidYMid meet">\n'
        '    <image width="896" height="1200" xlink:href="images/cover.jpg"/>\n'
        "  </svg>\n"
        "</div>"
    )
    files["OEBPS/cover.xhtml"] = xhtml_doc(
        "Cover — Two Pigeons",
        cover_body,
        epub_type="cover",
    ).replace("<body epub:type=\"cover\">", '<body epub:type="cover" class="cover-body">')

    # Title page
    title_body = (
        '<div class="title-page">\n'
        "  <h1>TWO PIGEONS</h1>\n"
        '  <hr class="rule"/>\n'
        '  <p class="subtitle">A Novel</p>\n'
        '  <p class="author">WALUSIMBI LEON</p>\n'
        '  <p class="edition">First Edition</p>\n'
        '  <p class="edition">Published by Walusimbi Leon</p>\n'
        "</div>"
    )
    files["OEBPS/title.xhtml"] = xhtml_doc("Two Pigeons", title_body, epub_type="titlepage")

    # Copyright page
    cp_html_parts = ['<section class="copyright">']
    for blk in [b.strip() for b in re.split(r"\n\s*\n", copyright_text) if b.strip()]:
        lines = [ln.strip() for ln in blk.split("\n") if ln.strip()]
        if lines and re.match(r"^(NON-AFFILIATION|TRADEMARKS|THIRD-PARTY MATERIAL)", lines[0]):
            cp_html_parts.append(f"  <h2>{html.escape(lines[0])}</h2>")
            if len(lines) > 1:
                cp_html_parts.append(f"  <p>{linkify(' '.join(lines[1:]))}</p>")
        else:
            joined = "<br/>".join(linkify(ln) for ln in lines)
            cp_html_parts.append(f"  <p>{joined}</p>")
    cp_html_parts.append("</section>")
    files["OEBPS/copyright.xhtml"] = xhtml_doc(
        "Copyright Notice", "\n".join(cp_html_parts), epub_type="copyright-page"
    )

    # Epigraph
    ep_body = f'<p class="epigraph">{format_inline(epigraph_text)}</p>'
    files["OEBPS/epigraph.xhtml"] = xhtml_doc("Epigraph", ep_body, epub_type="epigraph")

    # Navigation (nav.xhtml — serves as both EPUB 3 Nav Document and readable HTML TOC)
    nav_items = [
        '      <li><a href="title.xhtml">Title Page</a></li>',
        '      <li><a href="copyright.xhtml">Copyright &amp; Disclaimer Notice</a></li>',
        '      <li><a href="epigraph.xhtml">Epigraph</a></li>',
    ]
    for p in parts:
        nav_items.append(f'      <li class="toc-part"><a href="{p["href"]}">{html.escape(p["full_title"])}</a>')
        nav_items.append("        <ol>")
        for ch in p["chapters"]:
            nav_items.append(f'          <li><a href="{ch["href"]}">{html.escape(ch["full_title"])}</a></li>')
        nav_items.append("        </ol>")
        nav_items.append("      </li>")
    nav_items.append('      <li class="toc-part"><a href="bibliography.xhtml">Consolidated Bibliography</a></li>')
    nav_items.append('      <li class="toc-part"><a href="about.xhtml">About the Author</a></li>')

    nav_body = (
        '<nav epub:type="toc" id="toc">\n'
        '  <h1>Table of Contents</h1>\n'
        '  <hr class="rule"/>\n'
        "  <ol>\n"
        + "\n".join(nav_items)
        + "\n  </ol>\n"
        "</nav>\n"
        '<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n'
        "  <h2>Landmarks</h2>\n"
        "  <ol>\n"
        '    <li><a epub:type="cover" href="cover.xhtml">Cover</a></li>\n'
        '    <li><a epub:type="toc" href="nav.xhtml">Table of Contents</a></li>\n'
        '    <li><a epub:type="bodymatter" href="part_1.xhtml">Begin Reading</a></li>\n'
        '    <li><a epub:type="bibliography" href="bibliography.xhtml">Bibliography</a></li>\n'
        "  </ol>\n"
        "</nav>"
    )
    files["OEBPS/nav.xhtml"] = xhtml_doc("Table of Contents", nav_body)

    # Parts and chapters
    for p in parts:
        p_body = (
            '<div class="part-page">\n'
            f'  <p class="part-label">{html.escape(p["label"])}</p>\n'
            '  <hr class="rule"/>\n'
            f'  <h1 class="part-title">{html.escape(p["title"])}</h1>\n'
            "</div>"
        )
        files[f"OEBPS/{p['href']}"] = xhtml_doc(p["full_title"], p_body, epub_type="part")

        for ch in p["chapters"]:
            c_lines = [
                '<div class="chapter-header">',
                f'  <p class="chapter-label">{html.escape(ch["label"])}</p>',
                f'  <h1 class="chapter-title">{html.escape(ch["title"])}</h1>',
                '  <hr class="rule"/>',
                "</div>",
            ]
            after_break = True
            for blk in ch["blocks"]:
                if re.match(r"^-{3,}$", blk):
                    c_lines.append('<p class="scene-break">* * *</p>')
                    after_break = True
                else:
                    cls = ' class="first"' if after_break else ""
                    c_lines.append(f"<p{cls}>{format_inline(blk)}</p>")
                    after_break = False
            files[f"OEBPS/{ch['href']}"] = xhtml_doc(
                ch["full_title"], "\n".join(c_lines), epub_type="chapter"
            )

    # Bibliography
    bib_items = []
    cur = ""
    for raw_ln in bib_raw.split("\n"):
        t = raw_ln.strip()
        if not t:
            if cur:
                bib_items.append(cur.strip())
                cur = ""
            continue
        if re.match(r"^\d+\.\s+", t) or re.match(r"^Note:", t, re.IGNORECASE):
            if cur:
                bib_items.append(cur.strip())
            cur = t
        else:
            cur += " " + t
    if cur:
        bib_items.append(cur.strip())

    bib_html = [
        '<div class="chapter-header">',
        '  <h1 class="chapter-title">Consolidated Bibliography</h1>',
        '  <hr class="rule"/>',
        "</div>",
    ]
    for it in bib_items:
        if re.match(r"^\d+\.\s+", it):
            bib_html.append(f'<p class="bib-entry">{format_inline(it)}</p>')
        elif re.match(r"^Note:", it, re.IGNORECASE):
            bib_html.append(f'<p class="bib-note">{format_inline(it)}</p>')
        else:
            bib_html.append(f'<p class="about-body">{format_inline(it)}</p>')
    files["OEBPS/bibliography.xhtml"] = xhtml_doc(
        "Consolidated Bibliography", "\n".join(bib_html), epub_type="bibliography"
    )

    # About the Author
    about_blocks = [b.strip() for b in re.split(r"\n\s*\n", about_raw) if b.strip()]
    about_html = [
        '<div class="chapter-header">',
        '  <h1 class="chapter-title">About the Author</h1>',
        '  <hr class="rule"/>',
        "</div>",
    ]
    for idx, blk in enumerate(about_blocks):
        if idx < 2:
            about_html.append(f'<p class="about-body">{format_inline(blk)}</p>')
        else:
            lines = [linkify(ln.strip()) for ln in blk.split("\n") if ln.strip()]
            if idx == 2 and lines:
                lines[0] = f"<strong>{lines[0]}</strong>"
            about_html.append(f'<p class="about-sig">{"<br/>".join(lines)}</p>')
    files["OEBPS/about.xhtml"] = xhtml_doc("About the Author", "\n".join(about_html))

    # Build spine & manifest lists
    spine_ids = ["cover", "title", "copyright", "epigraph", "nav"]
    manifest_lines = [
        '    <item id="style" href="style.css" media-type="text/css"/>',
        '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
        '    <item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>',
        '    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" properties="svg"/>',
        '    <item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>',
        '    <item id="copyright" href="copyright.xhtml" media-type="application/xhtml+xml"/>',
        '    <item id="epigraph" href="epigraph.xhtml" media-type="application/xhtml+xml"/>',
        '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    ]
    for p in parts:
        manifest_lines.append(
            f'    <item id="{p["id"]}" href="{p["href"]}" media-type="application/xhtml+xml"/>'
        )
        spine_ids.append(p["id"])
        for ch in p["chapters"]:
            manifest_lines.append(
                f'    <item id="{ch["id"]}" href="{ch["href"]}" media-type="application/xhtml+xml"/>'
            )
            spine_ids.append(ch["id"])
    manifest_lines.append(
        '    <item id="bibliography" href="bibliography.xhtml" media-type="application/xhtml+xml"/>'
    )
    manifest_lines.append(
        '    <item id="about" href="about.xhtml" media-type="application/xhtml+xml"/>'
    )
    spine_ids.extend(["bibliography", "about"])

    spine_xml = "\n".join(
        f'    <itemref idref="{sid}" linear="yes"/>'
        if sid == "cover"
        else f'    <itemref idref="{sid}"/>'
        for sid in spine_ids
    )

    content_opf = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="en">\n'
        '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
        f'    <dc:identifier id="pub-id">urn:uuid:{book_uuid}</dc:identifier>\n'
        "    <dc:title>Two Pigeons</dc:title>\n"
        "    <dc:creator id=\"creator\">Walusimbi Leon</dc:creator>\n"
        '    <meta refines="#creator" property="role" scheme="marc:relators">aut</meta>\n'
        '    <meta refines="#creator" property="file-as">Walusimbi, Leon</meta>\n'
        "    <dc:language>en</dc:language>\n"
        "    <dc:publisher>Walusimbi Leon</dc:publisher>\n"
        "    <dc:date>2026</dc:date>\n"
        "    <dc:rights>Copyright © 2026 Walusimbi Leon. Licensed under CC BY-ND 4.0.</dc:rights>\n"
        "    <dc:description>In the invisible service corridors of Las Vegas, a hotel housekeeper finds a cocktail napkin bearing a drawing of two pigeons and a single line: Not all cages have bars. Across six parts and twenty-two chapters, Two Pigeons follows Elena and Ruby from midnight locker notes to a quiet courtyard life of their own.</dc:description>\n"
        "    <dc:subject>Literary Fiction</dc:subject>\n"
        "    <dc:subject>Contemporary Fiction</dc:subject>\n"
        "    <dc:subject>LGBTQ+ Fiction</dc:subject>\n"
        "    <dc:subject>Las Vegas</dc:subject>\n"
        f'    <meta property="dcterms:modified">{modified}</meta>\n'
        '    <meta name="cover" content="cover-image"/>\n'
        "  </metadata>\n"
        "  <manifest>\n"
        + "\n".join(manifest_lines)
        + "\n  </manifest>\n"
        '  <spine toc="ncx">\n'
        + spine_xml
        + "\n  </spine>\n"
        "  <guide>\n"
        '    <reference type="cover" title="Cover" href="cover.xhtml"/>\n'
        '    <reference type="toc" title="Table of Contents" href="nav.xhtml"/>\n'
        '    <reference type="text" title="Beginning" href="part_1.xhtml"/>\n'
        "  </guide>\n"
        "</package>\n"
    )
    files["OEBPS/content.opf"] = content_opf

    # EPUB 2 NCX navigation for Kindle compatibility
    play_order = 0
    nav_points = []

    def add_point(label: str, src: str, children=None, indent: str = "    "):
        nonlocal play_order
        play_order += 1
        pid = f"navPoint-{play_order}"
        out = [
            f'{indent}<navPoint id="{pid}" playOrder="{play_order}">',
            f"{indent}  <navLabel><text>{html.escape(label)}</text></navLabel>",
            f'{indent}  <content src="{src}"/>',
        ]
        if children:
            for c_label, c_src in children:
                play_order += 1
                cid = f"navPoint-{play_order}"
                out.extend(
                    [
                        f'{indent}  <navPoint id="{cid}" playOrder="{play_order}">',
                        f"{indent}    <navLabel><text>{html.escape(c_label)}</text></navLabel>",
                        f'{indent}    <content src="{c_src}"/>',
                        f"{indent}  </navPoint>",
                    ]
                )
        out.append(f"{indent}</navPoint>")
        nav_points.append("\n".join(out))

    add_point("Cover", "cover.xhtml")
    add_point("Title Page", "title.xhtml")
    add_point("Copyright & Disclaimer Notice", "copyright.xhtml")
    add_point("Table of Contents", "nav.xhtml")
    for p in parts:
        add_point(p["full_title"], p["href"], [(c["full_title"], c["href"]) for c in p["chapters"]])
    add_point("Consolidated Bibliography", "bibliography.xhtml")
    add_point("About the Author", "about.xhtml")

    toc_ncx = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
        "  <head>\n"
        f'    <meta name="dtb:uid" content="urn:uuid:{book_uuid}"/>\n'
        '    <meta name="dtb:depth" content="2"/>\n'
        '    <meta name="dtb:totalPageCount" content="0"/>\n'
        '    <meta name="dtb:maxPageNumber" content="0"/>\n'
        "  </head>\n"
        "  <docTitle><text>Two Pigeons</text></docTitle>\n"
        "  <docAuthor><text>Walusimbi Leon</text></docAuthor>\n"
        "  <navMap>\n"
        + "\n".join(nav_points)
        + "\n  </navMap>\n"
        "</ncx>\n"
    )
    files["OEBPS/toc.ncx"] = toc_ncx

    container_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n'
        "  <rootfiles>\n"
        '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n'
        "  </rootfiles>\n"
        "</container>\n"
    )

    with zipfile.ZipFile(OUT_EPUB, "w") as zf:
        # Per EPUB specification, mimetype MUST be first and stored uncompressed
        mt_info = zipfile.ZipInfo("mimetype")
        mt_info.compress_type = zipfile.ZIP_STORED
        zf.writestr(mt_info, b"application/epub+zip")

        zf.writestr("META-INF/container.xml", container_xml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)
        zf.write(COVER_PATH, "OEBPS/images/cover.jpg", compress_type=zipfile.ZIP_DEFLATED)

        for rel_path, content in files.items():
            zf.writestr(rel_path, content.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

    print(f"EPUB built successfully: {OUT_EPUB} ({os.path.getsize(OUT_EPUB):,} bytes, {len(parts)} parts, {sum(len(p['chapters']) for p in parts)} chapters)")


if __name__ == "__main__":
    build_epub()
