'use client';
import { useState } from 'react';
import { Icon, Modal, copyText, useSay } from '@/components/ui';

/** 正式保存のあとに出す、グループLINE用の文面。直してからコピーできる */
export function LineResult({ text, onClose }: { text: string; onClose: () => void }) {
  const say = useSay();
  const [v, setV] = useState(text);
  return (
    <Modal title="保存できました。おつかれさまでした" onClose={onClose}>
      <div className="row"><img src="/flower.png" alt="" width={56} style={{ animation: 'bloom .8s ease-out' }} /><p className="grow">従業員の画面に出ました。下の文面をコピーして、グループLINEに貼ってください。</p></div>
      <textarea aria-label="LINEの文面" rows={Math.min(14, v.split('\n').length + 1)} value={v} onChange={(e) => setV(e.target.value)} />
      <button type="button" className="btn big" onClick={async () => ((await copyText(v)) ? say('コピーしました') : say('コピーできませんでした。文面を長押しして選んでください', true))}><Icon n="copy" />文面をコピーする</button>
    </Modal>
  );
}
