import { geometry, sheetSvg, type SheetModel } from './sheet';

/** 画面にある表をそのまま使って、画像・PowerPoint・印刷にする（ブラウザで動く） */

async function toPng(m: SheetModel): Promise<{ data: string; w: number; h: number }> {
  const g = geometry(m);
  const pad = 10;
  const svg = sheetSvg(m, { pad, standalone: true });
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    img.src = url;
    await img.decode();
    const w = g.width + pad * 2;
    const h = g.height + pad * 2;
    const k = Math.min(3, 4000 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/png'), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 表1枚をスライド1枚に、縦横比を保って貼る */
export async function savePptx(models: SheetModel[], name: string) {
  const { default: Pptx } = await import('pptxgenjs');
  const p = new Pptx();
  p.layout = 'LAYOUT_WIDE';
  const W = 13.333;
  const H = 7.5;
  for (const m of models) {
    const { data, w, h } = await toPng(m);
    const k = Math.min((W - 0.4) / w, (H - 0.4) / h);
    p.addSlide().addImage({ data, x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k, altText: m.name });
  }
  await p.writeFile({ fileName: `${name}.pptx` });
}

/** A4 の1枚に収めて印刷する。印刷の画面で「PDF に保存」も選べる */
export function printSheets(models: SheetModel[]) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const land = models[0].orientation === 'landscape';
  const [w, h] = land ? [285, 198] : [200, 287];
  const d = f.contentDocument!;
  d.open();
  d.write(`<!doctype html><html lang="ja"><title>${models[0].name}</title><style>@page{size:A4 ${land ? 'landscape' : 'portrait'};margin:5mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0}div{width:${w}mm;height:${h}mm;display:flex;justify-content:center;align-items:center;break-after:page;overflow:hidden}div:last-child{break-after:auto}svg{width:100%;height:100%}</style><body>${models.map((m) => `<div>${sheetSvg(m)}</div>`).join('')}</body></html>`);
  d.close();
  setTimeout(() => {
    f.contentWindow!.focus();
    f.contentWindow!.print();
    setTimeout(() => f.remove(), 60000);
  }, 300);
}
