export function NoDatabase({ error = false }: { error?: boolean }) {
  return (
    <div className="center">
      <div className="card col">
        <img src="/logo.png" alt="訪問看護ステーション 花みずきプラス" style={{ width: 210, margin: '0 auto' }} />
        <h1 style={{ fontSize: 22 }}>{error ? 'データの保存場所につながりません' : 'あと少しで使えます'}</h1>
        <p>{error ? '少し待ってから、もう一度開いてください。続くときは、Vercel のデータベースの設定を確かめてください。' : 'データの保存場所（データベース）がまだつながっていません。Vercel の画面でデータベースを追加して、もう一度公開してください。'}</p>
      </div>
    </div>
  );
}
