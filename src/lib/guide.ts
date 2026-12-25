/** お助けキャラクターが話す中身。使い方マニュアル（管理者用）に合わせる */
export const HELPER = 'みずぽん';

export type FlowStep = 'staff' | 'clients' | 'compat' | 'make' | 'review';

export interface GuideStep {
  text: string;
  /** 指す場所。sel に合い、has の文字を含む、見えている最初のもの */
  sel?: string;
  has?: string;
  /** その場所がある画面。違う画面にいるときは、左のメニューを先に指す */
  at?: string;
  /** 「毎月のシフト」のどの手順か。違う手順にいるときは、上の①〜⑤を先に指す */
  flow?: FlowStep;
}

export interface Guide {
  id: string;
  title: string;
  steps: GuideStep[];
}

export const MENU: Record<string, string> = { '/admin': '毎月のシフト', '/admin/ahead': '先の予定', '/admin/overview': '全体を見る', '/admin/change': '急な変更', '/admin/map': '訪問マップ', '/admin/list': '名簿', '/admin/forms': '使用届', '/admin/settings': '設定' };
export const FLOW: Record<FlowStep, string> = { staff: '①職員', clients: '②利用者様', compat: '③相性', make: '④シフト表', review: '⑤確認・確定' };

const B = 'button, a.btn';
const M = '/admin';
const steps: Record<FlowStep, GuideStep[]> = {
  staff: [
    { at: M, flow: 'staff', sel: '.people .btn', has: '変える', text: '先月と変わる方だけ「変える」を押します。お休みの期間、退職、保留から選べます。' },
    { at: M, flow: 'staff', sel: B, has: '職員を追加', text: '新しい方は「職員を追加」から入れます。' },
    { at: M, flow: 'staff', sel: '.nextbar .btn', has: '名でよい', text: 'あとは「この◯名でよい」を押すだけ。①はこれで終わりです。' },
  ],
  clients: [
    { at: M, flow: 'clients', sel: '.people .btn', has: '変える', text: '終わる方やお休みの方は「変える」を押します。' },
    { at: M, flow: 'clients', sel: B, has: '利用者様を追加', text: '始まる方は「利用者様を追加」から入れます。' },
    { at: M, flow: 'clients', sel: '.nextbar .btn', has: '名でよい', text: 'よければ「この◯名でよい」を押して、相性の確認へ進みます。' },
  ],
  compat: [
    { at: M, flow: 'compat', sel: B, has: '同じでOK', text: 'お一人ずつ見て、先月と同じなら「同じでOK」を押します。' },
    { at: M, flow: 'compat', sel: '.main .card .btn', has: '変える', text: '違うところがあれば「変える」を押して、職員ごとに○か×を選びます。' },
    { at: M, flow: 'compat', sel: '.main .card .btn', has: '保留', text: '迷ったら「保留」で大丈夫。あとで決められます。' },
  ],
  make: [
    { at: M, flow: 'make', sel: '.seg button', has: 'お休みの希望', text: 'まず、お休みの希望を入れます。印を選んでから、勤務表のマスを押してください。' },
    { at: M, flow: 'make', sel: '.seg button', has: '案から選ぶ', text: '次に3つの案の件数を見くらべて、「この案を使う」を押します。迷ったら「先月と同じ担当」が安心です。' },
    { at: M, flow: 'make', sel: '.seg button', has: '手直し', text: '最後に手直しです。予定をつかんで、別の人の行へ動かせます。予定を押して、右に出る候補から選んでもかまいません。' },
    { at: M, flow: 'make', sel: B, has: '仮の担当を入れる', text: '担当がまだの訪問は「仮の担当を入れる」で、まとめて埋められます。' },
    { at: M, flow: 'make', sel: 'h2', has: '気になるところ', text: 'ここに出ている所だけ見れば大丈夫。全部をひとつずつ見なくていいですよ。' },
  ],
  review: [
    { at: M, flow: 'review', sel: '.main .seg button', has: '1か月', text: '1か月、1週間、1日を切り替えて、地図と忙しさを見ます。お名前を押すと、その人だけになります。' },
    { at: M, flow: 'review', sel: B, has: '版として確定する', text: 'よければ、ここで確定します。確定するまで、従業員の画面には出ません。' },
    { at: M, flow: 'review', text: '確定するとLINEの文面ができます。「文面をコピーする」を押して、グループLINEに貼れば完了です。' },
  ],
};

const start: GuideStep = { at: M, sel: '.main .btn.big', has: 'シフトづくりを始める', text: '上の矢印でつくる月を選んで、「シフトづくりを始める」を押します。先月の予定をもとに進めます。' };

export const GUIDES: Guide[] = [
  { id: 'first', title: 'はじめの準備（最初の1回）', steps: [
    { at: '/admin/list', sel: B, has: '過去のExcelから読み込む', text: '名簿は、過去のExcelからまとめて入れられます。選んだだけでは保存されないので、安心して試してください。' },
    { at: '/admin/settings', sel: B, has: '読み込みを始める', text: '続けて、今の行程表Excelを読み込みます。先月の予定が、来月のもとになります。' },
    { at: '/admin/settings', sel: B, has: '地図で探す', text: 'ステーションの住所を書いて、「地図で探す」、「保存する」の順に押します。' },
    { at: '/admin/settings', sel: 'label', has: '件数が多いと知らせる数', text: 'ここは、忙しさの色分けの目安です。最初は1人1日6件にしてあります。' },
    { at: '/admin/settings', sel: B, has: 'コピーする', text: '従業員のアドレスをコピーして、グループLINEに貼ります。知っている人はだれでも見られるので、ほかには貼らないでくださいね。' },
  ] },
  { id: 'month', title: '毎月のシフトづくり（①〜⑤）', steps: [
    { at: M, sel: '.flow', text: '上の①から⑤を、左から順に進めるだけです。途中でやめても、続きから始められます。' },
    { at: M, sel: '.todos', text: 'あと何が残っているかは、ここに出ます。押すと、その作業へ移ります。' },
    steps.staff[2], steps.clients[2], steps.compat[0], steps.make[1], steps.make[4], steps.review[1], steps.review[2],
  ] },
  { id: 'begin', title: '月初にすること', steps: [
    { at: '/admin/forms', sel: '.main .btn', has: 'Excelで出す', text: '前の月の車の使用届を出します。上で月と職員を選んで、「Excelで出す」を押します。' },
    { at: '/admin/forms', text: '「記録がまだのようです」と出ている日は、その行を押すと、代わりに記録できます。' },
    { at: '/admin/settings', sel: B, has: '今の控えを保存する', text: '月に1回、控えをパソコンに保存しておくと安心です。実名が入っているので、ほかの人には送らないでください。' },
    { at: M, sel: '.main h1', has: 'のシフト', text: '翌月のシフトは、月末までにつくります。上の矢印で月を変えて、①から順に進めましょう。' },
  ] },
  { id: 'ahead', title: '来月より先の予定を入れる', steps: [
    { at: '/admin/ahead', sel: '.main .seg button', has: '月', text: 'いつもの予定が、先の月まで写してあります。月、週、日を切り替えて見られます。' },
    { at: '/admin/ahead', sel: '.main .btn', has: '予定を足す', text: '新しい予定は「予定を足す」から。毎週や隔週もまとめて入れられます。' },
    { at: '/admin/ahead', sel: '.stchip', has: '未確認', text: '予定は「未確認」「仮予定」「確定」の3つに分かれます。ここを押すと、その予定だけになります。' },
    { at: '/admin/ahead', sel: 'aside h2', has: 'まとめて変える', text: '時間をずらす、担当を替えるなどは、ここでまとめてできます。1件だけなら、予定を押してください。' },
    { at: '/admin/ahead', text: 'ここで入れた予定は、その月のシフトを作るときに自動で入ります。それまで従業員の画面には出ません。' },
  ] },
  { id: 'urgent', title: '急なお休み・変更が出たとき', steps: [
    { at: '/admin/change', sel: '.main .seg button', has: '職員のお休み', text: '落ち着いて、いっしょにやりましょう。まず「職員のお休み」か「利用者様のご都合」を選びます。' },
    { at: '/admin/change', sel: '.main label.f', has: '日付', text: '日付を入れて、お休みの人と時間帯を選びます。利用者様のご都合なら、変わる訪問に印を付けます。' },
    { at: '/admin/change', sel: '.main label.f', has: '理由', text: '理由を書きます。LINEの文面に入るので、利用者様のお名前は書かないでください。' },
    { at: '/admin/change', sel: B, has: '別の案を見る', text: '変更の案が並びます。合わなければ「別の案を見る」を押します。' },
    { at: '/admin/change', sel: B, has: 'この案に決め', text: 'よい案に決めます。確定ずみの月は、押すとすぐに従業員の画面へ出ます。最後に、出てきた文面をグループLINEに貼ってください。' },
  ] },
];

/** 今いる画面の使い方 */
export const HERE: Record<string, GuideStep[]> = {
  '/admin/change': GUIDES.find((g) => g.id === 'urgent')!.steps,
  '/admin/ahead': GUIDES.find((g) => g.id === 'ahead')!.steps,
  '/admin/overview': [
    { at: '/admin/overview', sel: '.trend h3', has: '訪問件数', text: '上の4つは、6か月の増え方と減り方です。濃い棒が、いま見ている月です。' },
    { at: '/admin/overview', sel: '.main h2', has: '平準化のヒント', text: '件数の差が大きいときは、だれからだれへ何件ほど移すとよいか、目安が出ます。' },
    { at: '/admin/overview', sel: '.main .seg button', has: '1日あたり', text: '出勤の日数が違う方どうしは、「1日あたり」でくらべてください。点線が平均です。' },
  ],
  '/admin/map': [
    { at: '/admin/map', sel: '.main .seg button', has: 'この日の訪問', text: 'ピンの色は職員、番号は回る順です。「利用者様 全員」に切り替えると、全員の場所が出ます。' },
    { at: '/admin/map', sel: 'label.check', has: 'ピンの場所を直す', text: '場所がずれていたら、ここに印を付けて、ピンを正しい場所へ動かします。' },
  ],
  '/admin/list': [
    { at: '/admin/list', sel: '.main .seg button', has: '利用者様', text: '利用者様、職員、車を切り替えて見られます。行を押すと直せます。' },
    { at: '/admin/list', sel: B, has: '過去のExcelから読み込む', text: 'まとめて入れるときは、過去のExcelを選びます。今の名簿は、勝手に上書きされません。' },
    { at: '/admin/list', text: '退職やご利用の終了は、消さずに「終わる日」を入れてください。過去の表がそのまま残ります。' },
  ],
  '/admin/forms': GUIDES[2].steps.slice(0, 2),
  '/admin/settings': [
    { at: '/admin/settings', sel: B, has: 'コピーする', text: '従業員に送るアドレスは、ここでコピーできます。' },
    { at: '/admin/settings', sel: B, has: 'リンクをコピーする', text: '予実記録の地図に自宅を出したい方には、本人用リンクを、ご本人だけに送ります。' },
    { at: '/admin/settings', sel: B, has: '新しいアドレスにする', text: '職員が退職したときは、アドレスを新しくします。前のものは使えなくなるので、グループLINEに貼り直してください。' },
    { at: '/admin/settings', sel: B, has: '今の控えを保存する', text: '月に1回、控えをパソコンに保存しておくと安心です。' },
  ],
};
export const hereSteps = (path: string, flow: FlowStep | null) => (path === M ? (flow ? steps[flow] : [start]) : HERE[path] ?? [start]);

export const TROUBLES: [string, GuideStep][] = [
  ['操作をまちがえた', { at: M, sel: B, has: '元に戻す', text: '右上の「元に戻す」で、ひとつずつ戻せます。だいじょうぶですよ。' }],
  ['確定した内容を前に戻したい', { at: M, flow: 'review', sel: B, has: 'これまでの版を見る', text: '⑤の「これまでの版を見る」で「この版に戻す」を押し、もう一度確定します。' }],
  ['「まだ保存できていません」と出る', { text: '画面を閉じずに、電波を確かめてください。続けて何か操作すると、もう一度保存します。' }],
  ['従業員の画面に出ない', { at: M, flow: 'review', sel: B, has: '版として確定する', text: '「作成中」のままだと、従業員には見えません。⑤で確定してください。' }],
  ['地図にピンが出ない', { at: '/admin/list', sel: '.main .seg button', has: '利用者様', text: '名簿の住所を見てください。市町村の名前が抜けていると、見つかりません。' }],
  ['名簿や予定をまとめて戻したい', { at: '/admin/settings', sel: 'summary', has: '自動の控え', text: '「自動の控え」から戻せます。名簿、シフト、予実記録がすべて置きかわるので、よく確かめてから押してください。' }],
  ['代わりの人が出てこない', { text: '予定を押して「ほかの人も見る」を選ぶと、入れない理由もいっしょに出ます。' }],
];

/** 手が止まっていそうなときの一言。用事は言わず、ひと息ついてもらう */
export const REST = [
  'ちょっと、ひと息つきませんか？　踊って待っていますね。',
  'むずかしいところ、がんばっていますね。まずは深呼吸です。',
  '肩の力をぬいて、くるくる〜。あわてなくて大丈夫ですよ。',
  '行ったり来たり、おつかれさまです。お茶でもいかがですか？',
];
export const CHEER = ['いつもありがとうございます。今日もいい感じですよ！', 'その調子、その調子！', 'みなさんの一日は、このシフトのおかげで回っています。', 'ひとつ終わるごとに、花まるひとつです。'];
