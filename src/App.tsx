import { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Image as ImageIcon } from 'lucide-react';

interface ParsedSection {
  id: string;
  partLabel: string;
  title: string;
  content: string;
  wordCount: number;
}

const COVER_IMAGE_PATH = '/src/assets/images/two_pigeons_marketing_cover_1796747759958.jpg';

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function parseManuscript(raw: string): ParsedSection[] {
  const normalized = raw.replace(/\r\n/g, '\n');
  const sections: ParsedSection[] = [];

  const tocIdx = normalized.indexOf('TABLE OF CONTENTS');
  const tocEndIdx =
    tocIdx !== -1
      ? normalized.indexOf('================================================================================', tocIdx)
      : 0;
  const partOneIdx = normalized.indexOf('PART ONE: INVISIBLE CITIES', tocEndIdx !== -1 ? tocEndIdx : 0);
  const backMatterIdx = normalized.lastIndexOf('\nBACK MATTER\n');

  if (partOneIdx === -1) {
    return [
      {
        id: 'full',
        partLabel: 'Manuscript',
        title: 'Two Pigeons',
        content: normalized,
        wordCount: countWords(normalized),
      },
    ];
  }

  const frontText = normalized.slice(0, partOneIdx).trim();
  sections.push({
    id: 'front-matter',
    partLabel: 'Front Matter',
    title: 'Copyright, Non-Affiliation Notice & Contents',
    content: frontText,
    wordCount: countWords(frontText),
  });

  const bodyEnd = backMatterIdx !== -1 ? backMatterIdx : normalized.length;
  const bodyText = normalized.slice(partOneIdx, bodyEnd);

  const partRegex = /^(PART [A-Z]+: [^\n]+)/gm;
  const partMatches = [...bodyText.matchAll(partRegex)];

  for (let i = 0; i < partMatches.length; i++) {
    const partHeader = partMatches[i][1].trim();
    const start = partMatches[i].index ?? 0;
    const end = i + 1 < partMatches.length ? (partMatches[i + 1].index ?? bodyText.length) : bodyText.length;
    const partChunk = bodyText.slice(start, end);

    const chapterRegex = /^(Chapter [A-Za-z-]+: [^\n]+)/gm;
    const chapterMatches = [...partChunk.matchAll(chapterRegex)];

    for (let j = 0; j < chapterMatches.length; j++) {
      const chTitle = chapterMatches[j][1].trim();
      const cStart = chapterMatches[j].index ?? 0;
      const cEnd = j + 1 < chapterMatches.length ? (chapterMatches[j + 1].index ?? partChunk.length) : partChunk.length;
      const chBody = partChunk.slice(cStart, cEnd).trim();

      sections.push({
        id: `chapter-${sections.length}`,
        partLabel: partHeader,
        title: chTitle,
        content: chBody,
        wordCount: countWords(chBody),
      });
    }
  }

  if (backMatterIdx !== -1) {
    const backText = normalized.slice(backMatterIdx).trim();
    sections.push({
      id: 'back-matter',
      partLabel: 'Back Matter',
      title: 'Consolidated Bibliography & About the Author',
      content: backText,
      wordCount: countWords(backText),
    });
  }

  return sections;
}

export default function App() {
  const [manuscriptRaw, setManuscriptRaw] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('chapter-1');
  const [partFilter, setPartFilter] = useState<string>('ALL');
  const [coverFailed, setCoverFailed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    fetch('/manuscript.txt')
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load manuscript (${res.status})`);
        return res.text();
      })
      .then((text) => {
        if (!active) return;
        setManuscriptRaw(text);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load manuscript');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sections = useMemo(() => parseManuscript(manuscriptRaw), [manuscriptRaw]);

  const totalWords = useMemo(() => countWords(manuscriptRaw), [manuscriptRaw]);

  const partLabels = useMemo(() => {
    const unique: string[] = [];
    for (const s of sections) {
      if (!unique.includes(s.partLabel)) unique.push(s.partLabel);
    }
    return unique;
  }, [sections]);

  const filteredSections = useMemo(() => {
    if (partFilter === 'ALL') return sections;
    return sections.filter((s) => s.partLabel === partFilter);
  }, [sections, partFilter]);

  const activeIndex = useMemo(() => {
    const idx = sections.findIndex((s) => s.id === selectedId);
    return idx !== -1 ? idx : 0;
  }, [sections, selectedId]);

  const activeSection = sections[activeIndex];

  const handleSelectSection = (id: string) => {
    setSelectedId(id);
    const readerEl = document.getElementById('reader-pane');
    if (readerEl) {
      readerEl.scrollTop = 0;
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-zinc-900">
      {/* Top Navigation — 3-Zone Contract */}
      <header className="border-b border-zinc-200/80 bg-[#f7f5f0]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#edition"
            className="font-display text-2xl font-semibold tracking-tight text-zinc-900 whitespace-nowrap shrink-0"
          >
            Two Pigeons
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600">
            <a href="#edition" className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0">
              Edition
            </a>
            <a href="#kdp" className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0">
              Amazon KDP
            </a>
            <a href="#contents" className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0">
              Reader
            </a>
            <a href="#author" className="hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0">
              Author
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <a
              href="/manuscript.txt"
              download="manuscript.txt"
              className="inline-flex items-center gap-2 rounded-lg bg-[#1d2b44] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#152035] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Manuscript
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Split */}
        <section id="edition" className="mx-auto max-w-6xl px-6 pt-12 pb-10 lg:pt-16 lg:pb-14">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-zinc-500">
                  <span>First Edition</span>
                  <span aria-hidden="true">·</span>
                  <span>By Walusimbi Leon</span>
                  <span aria-hidden="true">·</span>
                  <span>CC BY-ND 4.0</span>
                </div>

                <h1 className="font-display mt-4 max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight text-zinc-950 text-balance sm:text-5xl lg:text-6xl">
                  Not all cages have bars.
                </h1>

                <p className="mt-6 max-w-xl text-base leading-relaxed text-zinc-700">
                  Across six parts and twenty-two chapters, <em className="font-display text-lg">Two Pigeons</em> follows Elena, a night-shift housekeeper on the Las Vegas Strip, and Ruby, a cocktail waitress hiding old pink ballet shoes in a studio closet, as an anonymous drawing on a hotel napkin pulls two invisible lives onto the same wire.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <a
                    href="#reader"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#1d2b44] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#152035] whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    Read Full Manuscript
                  </a>

                  <a
                    href="/Marketing%20cover.jpg"
                    download="Marketing cover.jpg"
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-5 py-2.5 text-sm font-medium text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-50 whitespace-nowrap shrink-0"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    Download Cover JPG
                  </a>
                </div>
              </div>

              <div className="mt-10 border-t border-zinc-200 pt-6">
                <p className="text-xs leading-relaxed text-zinc-500">
                  Independent literary fiction. Complete edition with Front Matter, Non-Affiliation &amp; Copyright Notice, Table of Contents, Consolidated Bibliography, and About the Author.
                </p>
              </div>
            </div>

            <div className="lg:col-span-5 flex items-stretch justify-center lg:justify-end">
              <div className="relative w-full max-w-sm overflow-hidden rounded-xl border border-zinc-200 bg-[#182235] shadow-md">
                {!coverFailed ? (
                  <img
                    src={COVER_IMAGE_PATH}
                    alt="Two Pigeons by Walusimbi Leon — Marketing Book Cover"
                    referrerPolicy="no-referrer"
                    onError={() => setCoverFailed(true)}
                    className="h-full w-full object-cover aspect-[3/4]"
                  />
                ) : (
                  <div className="flex aspect-[3/4] h-full w-full flex-col items-center justify-between bg-gradient-to-b from-[#1a253b] via-[#2b354c] to-[#1e1b24] p-8 text-center text-[#ece4cf]">
                    <div className="mt-8">
                      <p className="font-display text-4xl font-semibold tracking-wide">TWO PIGEONS</p>
                      <p className="mt-3 text-xs tracking-[0.25em] text-[#d6cba8]">WALUSIMBI LEON</p>
                    </div>
                    <p className="text-xs text-zinc-300">First Edition Marketing Cover</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-Column Edition Specifications Strip */}
          <div className="mt-10 grid grid-cols-2 gap-4 border-t border-b border-zinc-200 py-6 sm:grid-cols-4">
            <div>
              <p className="text-xs font-medium text-zinc-500">Total Manuscript</p>
              <p className="mt-1 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                {loading ? '97,615' : totalWords.toLocaleString()} words
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-zinc-500">Book Structure</p>
              <p className="mt-1 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                6 Parts · 22 Chapters
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-zinc-500">Paperback Interior</p>
              <p className="mt-1 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                300 Pages · 6 × 9 in
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-zinc-500">Rights &amp; License</p>
              <p className="mt-1 font-display text-2xl font-semibold text-zinc-950">
                CC BY-ND 4.0
              </p>
            </div>
          </div>
        </section>

        {/* Amazon KDP Publishing Files */}
        <section id="kdp" className="mx-auto max-w-6xl px-6 py-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-zinc-950">
                Amazon KDP Release Package
              </h2>
              <p className="mt-1 text-sm text-zinc-600">
                Print-ready paperback (B&amp;W interior, cream paper, <span className="tabular-nums">0.75 in</span> spine, <span className="tabular-nums">13.00 × 9.25 in</span> wrap with bleed), Kindle EPUB with embedded cover, and metadata.
              </p>
            </div>
            <a
              href="/Amazon%20KDP/Amazon%20KDP%20metadata.txt"
              download="Amazon KDP metadata.txt"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1d2b44] hover:underline whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Amazon KDP metadata.txt
            </a>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* eBook Package */}
            <div className="rounded-xl border border-zinc-200 bg-white p-6">
              <p className="text-xs font-medium text-zinc-500">Kindle Direct Publishing · eBook</p>
              <h3 className="font-display mt-1 text-2xl font-semibold text-zinc-950">
                Digital eBook Files
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                EPUB 3 with NCX navigation and embedded Marketing cover inside, plus the standalone JPG cover for KDP upload.
              </p>
              <div className="mt-5 divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
                <a
                  href="/Amazon%20KDP/eBook/Two%20Pigeons.epub"
                  download="Two Pigeons.epub"
                  className="flex items-center justify-between gap-4 py-3 text-zinc-800 transition-colors hover:text-[#1d2b44]"
                >
                  <span className="font-medium">Two Pigeons.epub</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 whitespace-nowrap shrink-0">
                    EPUB · Cover embedded
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </a>
                <a
                  href="/Amazon%20KDP/eBook/Marketing%20cover.jpg"
                  download="Marketing cover.jpg"
                  className="flex items-center justify-between gap-4 py-3 text-zinc-800 transition-colors hover:text-[#1d2b44]"
                >
                  <span className="font-medium">Marketing cover.jpg</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
                    896 × 1200 px
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </a>
              </div>
            </div>

            {/* Paperback Package */}
            <div className="rounded-xl border border-zinc-200 bg-white p-6">
              <p className="text-xs font-medium text-zinc-500">Kindle Direct Publishing · Paperback</p>
              <h3 className="font-display mt-1 text-2xl font-semibold text-zinc-950">
                Print-Ready Paperback Files
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                6 × 9 in mirrored-margin interior (no cover inside, 300 pages) paired with a full-wrap cover PDF and blank bottom-right barcode zone.
              </p>
              <div className="mt-5 divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
                <a
                  href="/Amazon%20KDP/paperback/Two%20Pigeons.pdf"
                  download="Two Pigeons.pdf"
                  className="flex items-center justify-between gap-4 py-3 text-zinc-800 transition-colors hover:text-[#1d2b44]"
                >
                  <span className="font-medium">Two Pigeons.pdf</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
                    300 pp · 6 × 9 in
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </a>
                <a
                  href="/Amazon%20KDP/paperback/Two%20Pigeons%20Full%20Wrap%20Cover.pdf"
                  download="Two Pigeons Full Wrap Cover.pdf"
                  className="flex items-center justify-between gap-4 py-3 text-zinc-800 transition-colors hover:text-[#1d2b44]"
                >
                  <span className="font-medium">Two Pigeons Full Wrap Cover.pdf</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
                    13.00 × 9.25 in
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </a>
                <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-xs font-medium text-zinc-500">300 DPI Cover Panels</span>
                  <div className="flex items-center gap-4 text-xs font-medium text-[#1d2b44]">
                    <a
                      href="/Amazon%20KDP/paperback/front.jpg"
                      download="front.jpg"
                      className="hover:underline whitespace-nowrap shrink-0"
                    >
                      front.jpg
                    </a>
                    <a
                      href="/Amazon%20KDP/paperback/spine.jpg"
                      download="spine.jpg"
                      className="hover:underline whitespace-nowrap shrink-0"
                    >
                      spine.jpg
                    </a>
                    <a
                      href="/Amazon%20KDP/paperback/back.jpg"
                      download="back.jpg"
                      className="hover:underline whitespace-nowrap shrink-0"
                    >
                      back.jpg
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Contents & Full Manuscript Reader */}
        <section id="contents" className="mx-auto max-w-6xl px-6 py-10">
          <div id="reader" className="scroll-mt-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-display text-3xl font-semibold tracking-tight text-zinc-950">
                  Complete Manuscript Reader
                </h2>
                <p className="mt-1 text-sm text-zinc-600">
                  Browse front matter, all six parts, twenty-two chapters, bibliography, and author biography directly from <span className="font-medium text-zinc-800">manuscript.txt</span>.
                </p>
              </div>
              <a
                href="/manuscript.txt"
                download="manuscript.txt"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1d2b44] hover:underline whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Save plain-text manuscript
              </a>
            </div>

            {/* Part Filter Bar */}
            <div className="mt-6 flex flex-wrap items-center gap-1.5 rounded-lg bg-[#ece8df] p-1">
              <button
                type="button"
                onClick={() => setPartFilter('ALL')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  partFilter === 'ALL'
                    ? 'bg-white text-zinc-950 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                All Sections
              </button>
              {partLabels.map((label) => {
                const shortLabel = label.includes(':') ? label.split(':')[0] : label;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setPartFilter(label)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      partFilter === label
                        ? 'bg-white text-zinc-950 shadow-sm'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
                Loading full manuscript text...
              </div>
            ) : loadError ? (
              <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
                {loadError}
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Chapter List */}
                <aside className="lg:col-span-4 rounded-xl border border-zinc-200 bg-white p-3 max-h-[680px] overflow-y-auto">
                  <div className="space-y-1">
                    {filteredSections.map((sec) => {
                      const isActive = sec.id === activeSection?.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => handleSelectSection(sec.id)}
                          className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                            isActive
                              ? 'bg-[#1d2b44] text-white'
                              : 'text-zinc-700 hover:bg-[#f4f1ea]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[11px] font-medium truncate ${
                                isActive ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {sec.partLabel}
                            </span>
                            <span
                              className={`text-[11px] tabular-nums shrink-0 ${
                                isActive ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {sec.wordCount.toLocaleString()} w
                            </span>
                          </div>
                          <p className="mt-0.5 text-sm font-medium leading-snug">{sec.title}</p>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Active Reading Pane */}
                <article className="lg:col-span-8 flex flex-col rounded-xl border border-zinc-200 bg-white">
                  {activeSection && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 px-6 py-4">
                        <div>
                          <p className="text-xs font-medium text-zinc-500">
                            {activeSection.partLabel} · <span className="tabular-nums">{activeSection.wordCount.toLocaleString()} words</span>
                          </p>
                          <h3 className="font-display mt-0.5 text-2xl font-semibold text-zinc-950">
                            {activeSection.title}
                          </h3>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={activeIndex === 0}
                            onClick={() => activeIndex > 0 && handleSelectSection(sections[activeIndex - 1].id)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={activeIndex === sections.length - 1}
                            onClick={() =>
                              activeIndex < sections.length - 1 &&
                              handleSelectSection(sections[activeIndex + 1].id)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div
                        id="reader-pane"
                        className="h-[600px] overflow-y-auto px-6 py-8 sm:px-10"
                      >
                        <div className="mx-auto max-w-[65ch] whitespace-pre-wrap text-[15px] leading-[1.8] text-zinc-800">
                          {activeSection.content}
                        </div>
                      </div>
                    </>
                  )}
                </article>
              </div>
            )}
          </div>
        </section>

        {/* Author & Copyright */}
        <section id="author" className="mx-auto max-w-6xl px-6 py-12 border-t border-zinc-200">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="text-xs font-medium text-zinc-500">About the Author</p>
              <h2 className="font-display mt-2 text-3xl font-semibold tracking-tight text-zinc-950">
                Walusimbi Leon
              </h2>
              <p className="mt-1 text-sm font-medium text-zinc-600">
                Author · Developer · Founder, SGSS
              </p>

              <div className="mt-5 space-y-4 text-sm leading-relaxed text-zinc-700">
                <p>
                  Walusimbi Leon is a software developer, self-publishing author, and the founder of SGSS. SGSS began as a self-help initiative for spiritual growth and has grown into a parent brand for Discord games, web and mobile apps, and entertainment media, including books, audiobooks, and songs.
                </p>
                <p>
                  Walusimbi builds software that delivers engaging digital experiences to people around the world. He has self-published more than 10 books across multiple genres, including public domain works available for free reading and PDF download alongside his Amazon Kindle releases. He has also built and deployed more than 10 open-source web and mobile apps and games on GitHub.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-medium text-[#1d2b44]">
                <a
                  href="https://amazon.com/author/walusimbileon"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
                >
                  Amazon Author Page
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <a
                  href="https://github.com/Walusimbi-Leon"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
                >
                  GitHub
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <a
                  href="https://linkedin.com/in/walusimbileon"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
                >
                  LinkedIn
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <a
                  href="https://discord.gg/sRdgEJmDwp"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:underline whitespace-nowrap shrink-0"
                >
                  Discord Community
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-zinc-200 bg-[#efece5] p-6">
              <p className="text-xs font-medium text-zinc-500">Copyright &amp; Disclaimer</p>
              <h3 className="font-display mt-1 text-xl font-semibold text-zinc-950">
                Two Pigeons · First Edition
              </h3>
              <p className="mt-3 text-xs leading-relaxed text-zinc-700">
                Copyright © 2026 Walusimbi Leon. Licensed under the Creative Commons Attribution-NoDerivatives 4.0 International License (CC BY-ND 4.0). Published by Walusimbi Leon.
              </p>
              <p className="mt-3 text-xs leading-relaxed text-zinc-700">
                This is an independent work of literary fiction. It is not affiliated with, authorized, sponsored, or endorsed by any of the characters, individuals, hotels, casinos, landmarks, organizations, or venues that might be mentioned in the book.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-[#f7f5f0]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-6 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
          <span>Two Pigeons · Copyright © 2026 Walusimbi Leon · CC BY-ND 4.0</span>
          <div className="flex items-center gap-6">
            <a href="/manuscript.txt" download="manuscript.txt" className="hover:text-zinc-900">
              manuscript.txt
            </a>
            <a href="/Marketing%20cover.jpg" download="Marketing cover.jpg" className="hover:text-zinc-900">
              Marketing cover.jpg
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
