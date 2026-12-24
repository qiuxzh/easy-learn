import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EpubTocItem } from '@shared/types/library';
import { readEpubDocMeta } from '../doc-meta';
import { EpubArchive } from '../archive';
import { makeEpub } from '@main/service/library/__test__/resource-fixtures';

let rootDir: string;

beforeAll(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-epub-parser-test-'));
});

afterAll(() => {
  if (rootDir) fs.rmSync(rootDir, { recursive: true, force: true });
});

async function writeEpub(name: string, bytes: Uint8Array): Promise<string> {
  const filePath = path.join(rootDir, name);
  fs.writeFileSync(filePath, bytes);
  return filePath;
}

describe('EPUB 结构解析', () => {
  it('解析 EPUB3 NAV，并把目录项映射到 section 下标', async () => {
    const filePath = await writeEpub('nav.epub', await makeEpub());
    const meta = await readEpubDocMeta(filePath);

    expect(meta.sections?.map(section => section.title)).toEqual(['第一章 起点', '第二章 继续']);
    expect(meta.sections?.map(section => section.charCount)).toEqual([11, 11]);
    expect(meta.toc?.map(item => item.title)).toEqual(['第一章 起点', '第二章 继续']);
    expect(meta.toc?.map(item => item.sectionIndex)).toEqual([0, 1]);

    const archive = await EpubArchive.open(filePath);
    expect(await archive.readSectionText(0)).toContain('第一章正文');
    archive.dispose();
  });

  it('解析 EPUB2 NCX，并保留嵌套目录', async () => {
    const filePath = await writeEpub('ncx.epub', await makeNcxEpub());
    const meta = await readEpubDocMeta(filePath);

    expect(meta.sections?.map(section => section.title)).toEqual(['第一章', '第二章']);
    expect(meta.toc?.[0]?.title).toBe('第一部');
    expect(meta.toc?.[0]?.subitems?.map(item => item.title)).toEqual(['第一章', '第二章']);
    expect(meta.toc?.[0]?.subitems?.map(item => item.sectionIndex)).toEqual([0, 1]);

    const archive = await EpubArchive.open(filePath);
    expect(await archive.readSectionText(1)).toContain('第二章正文');
    archive.dispose();
  });

  it('没有 NAV/NCX 时返回空目录，而不是抛错', async () => {
    const filePath = await writeEpub('no-toc.epub', await makeNoTocEpub());
    const meta = await readEpubDocMeta(filePath);

    expect(meta.toc).toEqual([]);
    expect(meta.sections).toHaveLength(2);
  });

  it('嵌套 NAV 的目录 id 唯一，层级正确', async () => {
    const filePath = await writeEpub('nested-nav.epub', await makeNestedNavEpub());
    const meta = await readEpubDocMeta(filePath);

    expect(meta.toc).toHaveLength(1);
    expect(meta.toc?.[0]).toMatchObject({ title: '第一部', level: 0 });
    expect(meta.toc?.[0]?.subitems?.map(item => item.level)).toEqual([1, 1]);

    const ids = collectTocIds(meta.toc ?? []);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/** 递归收集目录 id，供唯一性断言使用。 */
function collectTocIds(items: readonly EpubTocItem[]): string[] {
  return items.flatMap(item => [item.id, ...collectTocIds(item.subitems ?? [])]);
}

/** 造一本两节、NAV 目录含一层嵌套的 EPUB。 */
async function makeNestedNavEpub(): Promise<Uint8Array> {
  return makeEpubWithToc({
    ncx: false,
    nav: true,
    nestedNav: true,
  });
}

/** 造一本两节、只有 NCX 的 EPUB2。 */
async function makeNcxEpub(): Promise<Uint8Array> {
  return makeEpubWithToc({
    ncx: true,
    nav: false,
  });
}

/** 造一本两节、完全没有目录的 EPUB。 */
async function makeNoTocEpub(): Promise<Uint8Array> {
  return makeEpubWithToc({
    ncx: false,
    nav: false,
  });
}

async function makeEpubWithToc(options: {
  ncx: boolean;
  nav: boolean;
  nestedNav?: boolean;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
  );

  const ncxManifest = options.ncx
    ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
    : '';
  const navManifest = options.nav
    ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    : '';
  const spineToc = options.ncx ? ' toc="ncx"' : '';

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:ncx</dc:identifier>
    <dc:title>NCX 测试书</dc:title>
  </metadata>
  <manifest>
    ${ncxManifest}
    ${navManifest}
    <item id="ch1" href="Text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="Text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine${spineToc}><itemref idref="ch1"/><itemref idref="ch2"/></spine>
</package>`
  );

  if (options.ncx) {
    zip.file(
      'OEBPS/toc.ncx',
      `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="part1">
      <navLabel><text>第一部</text></navLabel>
      <content src="Text/ch1.xhtml"/>
      <navPoint id="ch1">
        <navLabel><text>第一章</text></navLabel>
        <content src="Text/ch1.xhtml"/>
      </navPoint>
      <navPoint id="ch2">
        <navLabel><text>第二章</text></navLabel>
        <content src="Text/ch2.xhtml"/>
      </navPoint>
    </navPoint>
  </navMap>
</ncx>`
    );
  }

  if (options.nav) {
    const navList = options.nestedNav
      ? `<li><a href="Text/ch1.xhtml">第一部</a><ol>
    <li><a href="Text/ch1.xhtml">第一章</a></li>
    <li><a href="Text/ch2.xhtml">第二章</a></li>
  </ol></li>`
      : `<li><a href="Text/ch1.xhtml">第一章</a></li>
    <li><a href="Text/ch2.xhtml">第二章</a></li>`;

    zip.file(
      'OEBPS/nav.xhtml',
      `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <body><nav epub:type="toc"><ol>
    ${navList}
  </ol></nav></body>
</html>`
    );
  }

  zip.file(
    'OEBPS/Text/ch1.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>第一章</title></head>
<body><h1>第一章</h1><p>第一章正文。</p></body></html>`
  );
  zip.file(
    'OEBPS/Text/ch2.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>第二章</title></head>
<body><h1>第二章</h1><p>第二章正文。</p></body></html>`
  );

  return zip.generateAsync({ type: 'uint8array' });
}
