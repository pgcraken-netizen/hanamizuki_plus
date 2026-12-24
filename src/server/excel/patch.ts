import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const colNum = (ref: string) => Array.from(ref.replace(/\d/g, '')).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

export type Value = string | number | null | { f: string; v: string | number };

/**
 * ひな型の Excel を、図形（丸囲みの文字）や印刷設定を残したまま書き換える。
 * 一般的なライブラリで開いて保存し直すと図形が消えるため、必要なマスの XML だけを直す。
 */
export class XlsxPatch {
  private constructor(private zip: JSZip, private file: string, private xml: string, private styles: string) {}

  static async open(name: string, sheetFile = 'xl/worksheets/sheet1.xml') {
    const zip = await JSZip.loadAsync(await fs.readFile(path.join(process.cwd(), 'templates', name)));
    return new XlsxPatch(zip, sheetFile, await zip.file(sheetFile)!.async('string'), await zip.file('xl/styles.xml')!.async('string'));
  }

  private row(r: number) {
    const m = new RegExp(`<row r="${r}"[^>]*>([\\s\\S]*?)</row>`).exec(this.xml);
    if (!m) throw new Error(`ひな型に ${r} 行目がありません`);
    return m;
  }

  styleOf(ref: string): string {
    const m = new RegExp(`<c r="${ref}"([^>]*)>`).exec(this.xml);
    return /\bs="(\d+)"/.exec(m?.[1] ?? '')?.[1] ?? '0';
  }

  /** 元のマスの書式を写し、長い文字が縮んで収まる書式を作る */
  shrinkStyle(from: string): string {
    const m = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(this.styles)!;
    const xfs = [...m[1].matchAll(/<xf\b[^>]*?\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g)].map((x) => x[0]);
    const open = /<xf\b[^>]*?(?=\/?>)/.exec(xfs[Number(from)])![0].replace(/\s+applyAlignment="\d"/, '').replace(/\/$/, '');
    const added = `${open} applyAlignment="1"><alignment horizontal="left" vertical="center" shrinkToFit="1"/></xf>`;
    const next = [...xfs, added];
    this.styles = this.styles.replace(m[0], `<cellXfs count="${next.length}">${next.join('')}</cellXfs>`);
    return String(next.length - 1);
  }

  set(ref: string, value: Value, style?: string) {
    const r = Number(ref.replace(/\D/g, ''));
    const m = this.row(r);
    const s = ` s="${style ?? this.styleOf(ref)}"`;
    let cell: string;
    if (value === null || value === '') cell = `<c r="${ref}"${s}/>`;
    else if (typeof value === 'number') cell = `<c r="${ref}"${s}><v>${value}</v></c>`;
    else if (typeof value === 'string') cell = `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
    else cell = `<c r="${ref}"${s}${typeof value.v === 'string' ? ' t="str"' : ''}><f>${esc(value.f)}</f><v>${esc(String(value.v))}</v></c>`;
    const cells = [...m[1].matchAll(/<c\b[^>]*?\/>|<c\b[^>]*>[\s\S]*?<\/c>/g)].map((x) => ({ ref: /\br="([A-Z]+\d+)"/.exec(x[0])![1], xml: x[0] }));
    const i = cells.findIndex((x) => x.ref === ref);
    if (i >= 0) cells[i].xml = cell;
    else cells.push({ ref, xml: cell });
    cells.sort((a, b) => colNum(a.ref) - colNum(b.ref));
    const open = m[0].slice(0, m[0].indexOf('>') + 1);
    this.xml = this.xml.slice(0, m.index) + open + cells.map((x) => x.xml).join('') + '</row>' + this.xml.slice(m.index + m[0].length);
  }

  restyle(ref: string, style: string) {
    this.xml = this.xml.replace(new RegExp(`(<c r="${ref}"[^>]*?\\bs=")\\d+"`), `$1${style}"`);
  }

  merge(ranges: string[]) {
    this.xml = this.xml.replace(/<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/, (_, inner: string) => {
      const all = [...inner.matchAll(/ref="([^"]+)"/g)].map((x) => x[1]).filter((x) => !ranges.includes(x)).concat(ranges);
      return `<mergeCells count="${all.length}">${all.map((x) => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>`;
    });
  }

  /** ほかのシート（祝日の一覧など）の XML をまるごと直す */
  async editFile(name: string, fn: (xml: string) => string) {
    this.zip.file(name, fn(await this.zip.file(name)!.async('string')));
  }

  async rename(from: string, to: string) {
    await this.editFile('xl/workbook.xml', (s) => s.replaceAll(`name="${from}"`, `name="${esc(to)}"`).replaceAll(`'${from}'!`, `'${esc(to)}'!`));
  }

  async save(): Promise<Buffer> {
    this.zip.file(this.file, this.xml);
    this.zip.file('xl/styles.xml', this.styles);
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }
}

/** Excel の日付の通し番号 */
export const serial = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000) + 25569;
