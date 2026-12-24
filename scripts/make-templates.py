"""使用届のひな型から職員名などを取り除いて templates/ に置く。

使い方: python3 scripts/make-templates.py <個人車両使用届.xlsx> <社有車貸与使用届_書式.xlsx>
図形（丸囲みの文字）を残すため、Excel を開き直さず XML を直接書き換える。
"""
import re, sys, zipfile

CORE = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>hanamizuki-plus</dc:creator></cp:coreProperties>')
APP = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>'


def load(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist()}


def save(path, files):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for n in sorted(files, key=lambda x: (x != '[Content_Types].xml', x)):
            z.writestr(n, files[n])


def edit(files, name, fn):
    files[name] = fn(files[name].decode('utf-8')).encode('utf-8')


def drop(files, *names):
    for n in names:
        files.pop(n, None)
        edit(files, '[Content_Types].xml', lambda s, n=n: re.sub(r'<Override\b[^>]*PartName="/%s"[^>]*/>' % re.escape(n), '', s))


def meta(files):
    files['docProps/core.xml'] = CORE.encode()
    files['docProps/app.xml'] = APP.encode()


def kojin(src, dst):
    f = load(src)
    sheet = 'xl/worksheets/sheet1.xml'
    # 申請者の名前（H5）と年月を空にし、使わない文字列を消す
    edit(f, sheet, lambda s: re.sub(r'<c r="(H5|A5|D5)"([^>]*?) t="s"([^>]*)><v>\d+</v></c>', r'<c r="\1"\2\3/>', s))
    edit(f, sheet, lambda s: re.sub(r'<c r="(A5|D5)"([^>]*)><v>[^<]*</v></c>', r'<c r="\1"\2/>', s))
    used = {int(x) for x in re.findall(r't="s"[^>]*><v>(\d+)</v>', f[sheet].decode())}
    i = -1

    def keep(m):
        nonlocal i
        i += 1
        return m.group(0) if i in used else '<si><t></t></si>'
    edit(f, 'xl/sharedStrings.xml', lambda s: re.sub(r'<si>.*?</si>|<si/>', keep, s, flags=re.S))
    edit(f, 'xl/workbook.xml', lambda s: re.sub(r'(<sheet\b[^>]*name=")[^"]*', r'\1使用届', s))
    edit(f, 'xl/workbook.xml', lambda s: re.sub(r'<definedNames>.*?</definedNames>|<mc:AlternateContent.*?</mc:AlternateContent>|<xr:revisionPtr[^>]*/>', '', s, flags=re.S))
    edit(f, 'xl/_rels/workbook.xml.rels', lambda s: re.sub(r'<Relationship\b[^>]*calcChain[^>]*/>', '', s))
    drop(f, 'xl/calcChain.xml')
    meta(f)
    save(dst, f)


def shayou(src, dst):
    f = load(src)
    wb = f['xl/workbook.xml'].decode()
    names = re.findall(r'<sheet\b[^>]*?name="([^"]*)"[^>]*?r:id="(rId\d+)"', wb)
    keep = {'原本', '祝日'}
    for idx, (name, rid) in enumerate(names):
        if name in keep:
            continue
        edit(f, 'xl/workbook.xml', lambda s: re.sub(r'<sheet\b[^>]*name="%s"[^>]*/>' % re.escape(name), '', s))
        edit(f, 'xl/_rels/workbook.xml.rels', lambda s: re.sub(r'<Relationship\b[^>]*Id="%s"[^>]*/>' % rid, '', s))
        n = idx + 1
        rels = f.pop('xl/worksheets/_rels/sheet%d.xml.rels' % n, b'').decode()
        for d in re.findall(r'drawings/(drawing\d+\.xml)', rels):
            drop(f, 'xl/drawings/' + d)
        drop(f, 'xl/worksheets/sheet%d.xml' % n)
    edit(f, 'xl/workbook.xml', lambda s: re.sub(r'<definedName\b[^>]*localSheetId="[12]"[^>]*>.*?</definedName>', '', s))
    meta(f)
    save(dst, f)


kojin(sys.argv[1], 'templates/kojin.xlsx')
shayou(sys.argv[2], 'templates/shayou.xlsx')
