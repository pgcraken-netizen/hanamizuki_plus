'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import { Helper, HelperSwitch } from '@/components/admin/Helper';
import { StoreProvider, useStore } from '@/components/admin/store';
import { Icon, Loading, ToastProvider, call, type IconName } from '@/components/ui';

const NAV: [string, [string, string, IconName][]][] = [
  ['毎月の作業', [['/admin', '毎月のシフト', 'cal'], ['/admin/ahead', '先の予定', 'ahead']]],
  ['困ったとき', [['/admin/change', '急な変更', 'swap']]],
  ['見る・直す', [['/admin/overview', '全体を見る', 'chart'], ['/admin/map', '訪問マップ', 'map'], ['/admin/list', '名簿', 'people'], ['/admin/forms', '使用届', 'car'], ['/admin/settings', '設定', 'gear']]],
];

function Side() {
  const path = usePathname();
  const { admin, saving } = useStore();
  return (
    <aside className="side">
      <Link href="/admin"><img src="/logo.png" alt="訪問看護ステーション 花みずきプラス" style={{ width: 172, display: 'block' }} /></Link>
      <nav aria-label="メニュー">
        {NAV.map(([group, items]) => <Fragment key={group}><span className="group">{group}</span>{items.map(([href, label, icon]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}><Icon n={icon} />{label}</Link>)}</Fragment>)}
        <HelperSwitch />
      </nav>
      <div className="foot col tight" style={{ marginTop: 'auto' }}>
        <img className="petal" src="/flower.png" alt="" />
        <span className="mut">{admin.name}さん</span>
        <span className="mut" role="status">{saving === 'saved' ? '自動で保存しています' : saving === 'saving' ? '保存しています…' : <span className="err">まだ保存できていません</span>}</span>
        <button type="button" className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => call('/api/auth', { action: 'logout' }).finally(() => (location.href = '/login'))}>ログアウト</button>
      </div>
    </aside>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <StoreProvider
        fallback={(error) => error ? (
          <div className="center"><div className="card col"><h2>うまく開けませんでした</h2><p>{error}</p><button type="button" className="btn" onClick={() => location.reload()}>もう一度開く</button></div></div>
        ) : <Loading />}
      >
        <div className="shell"><Side /><main className="main">{children}</main></div>
        <Helper />
      </StoreProvider>
    </ToastProvider>
  );
}
