"""三国对读：用两份词表分别统计《三国演义》和《三国志》里的人物称谓。"""
import argparse
import csv
import json
import logging
import re
import sys
import webbrowser
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE / 'vendor'))  # 随附 jieba 的分词模块，也可以用 pip 安装完整版
import jieba

BOOK = BASE / 'data' / 'sanguo.txt'
NAMES = BASE / 'data' / 'names.txt'
RECORDS = BASE / 'data' / 'records.txt'
HISTORY_NAMES = BASE / 'data' / 'records_names.txt'

# 只在《三国志》的指定卷内使用。比如卷十一写的“孔明”是胡昭的字。
WEI, SHU = range(1, 31), range(31, 46)
LIMITS = {
    '太祖': WEI, '太祖武皇帝': WEI, '武皇帝': WEI,
    '先主': SHU, '后主': SHU, '孔明': SHU, '益德': SHU,
    '忠武侯': [35], '大桥': [54], '小桥': [54],
}
HEADING = re.compile(r'^第[〇○零一二三四五六七八九十百千两0-9０-９]+[回卷][：:、.\s]*(.*)$')
# 以下词组优先整词切分，避免把地名和祠名当成人名。
PROTECTED = ('卧龙冈', '卧龙岗', '卧龙山', '卧龙先生庙', '武侯祠', '武侯庙', '武侯墓', '先主庙',
             '貂蝉内侍', '光武皇帝', '司马德操')


def read_names(path):
    people, owner = {}, {}
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        words = line.partition('#')[0].split()
        if not words:
            continue
        for word in words:
            if word in owner or not re.fullmatch(r'[\u3400-\u9fff]{2,}', word):
                raise ValueError('称谓重复或格式不正确：' + word)
            owner[word] = words[0]
        people[words[0]] = words
    if not people:
        raise ValueError('人物表为空')
    return people, owner


def split_book(text):
    """标题单独保存，不计入词频。没有回目的短文视为一段。"""
    chapters = []
    for line in text.splitlines():
        line = line.strip()
        match = HEADING.match(line)
        if match:
            chapters.append([match.group(1) or '未命名', []])
        elif line and chapters:
            chapters[-1][1].append(line)
    if not chapters and text.strip():
        chapters = [['导入文本', [text.strip()]]]
    if not chapters or any(not body for title, body in chapters):
        raise ValueError('文件为空或有回目缺少正文，请检查输入文件。')
    return [(title, '\n'.join(body)) for title, body in chapters]


def tokenizer(owner):
    jieba.setLogLevel(logging.ERROR)
    cutter = jieba.Tokenizer()
    # 每次从附带词典构建，避免不同电脑的旧缓存影响分词。
    with TemporaryDirectory() as folder:
        cutter.tmp_dir = folder
        cutter.initialize()
    # 初跑会把“孔明笑”切成一个词。逐项检查后，禁用这些错误的长词。
    for word in (BASE / 'data' / 'split_words.txt').read_text(encoding='utf-8').split():
        cutter.del_word(word)
    for word in owner:
        cutter.add_word(word, freq=100000, tag='nr')
    for word in PROTECTED:
        cutter.add_word(word, freq=1000000)
    return cutter


def analyze_chapter(title, body, cutter, owner):
    counts, forms = Counter(), Counter()
    sentences = []
    # 用分句保存实际词元，读者可以在网页中逐句核对。
    for sentence in re.split(r'(?<=[。！？；])(?=[^」』”])|\n+', body):
        words = [w for w in cutter.lcut(sentence, HMM=False) if w.strip()]
        if not words:
            continue
        sentences.append(' '.join(words))
        for word in words:
            if word in owner:
                counts[owner[word]] += 1
                forms[word] += 1
    return dict(title=title, counts=counts, forms=forms, lines=sentences,
                chars=len(re.findall(r'[\u3400-\u9fff]', body)))


def build(text, names=NAMES, verbose=False, history=False):
    unit = '卷' if history else '回'
    title_of_book = '三国志' if history else '三国演义'
    if history:
        names = HISTORY_NAMES
    people, owner = read_names(names)
    chapters = split_book(text)
    cutter = tokenizer(owner)
    results, total, forms = [], Counter(), Counter()
    # 单字只收集上下文供复核，和正式的计数分开。
    short = '亮' if history else '操'
    pattern = re.compile(r'(?:^|[。！？；：」])(' + short + r')(?=曰)', re.M)
    candidates = []
    for i, (title, body) in enumerate(chapters, 1):
        # 同一个词在不同卷可能指不同人。只改变本卷的查找表，保留原始分词。
        excluded = [w for w, volumes in LIMITS.items() if history and i not in volumes]
        local = {w: n for w, n in owner.items() if w not in excluded}
        row = analyze_chapter(title, body, cutter, local)
        row['excluded'] = excluded
        for match in pattern.finditer(body):
            pos = match.start(1)
            sample = body[max(0, pos-24):pos+32].replace('\n', '')
            candidates.append([title_of_book, str(i) + unit, title, short + '曰', sample])
        results.append(row)
        total.update(row['counts'])
        forms.update(row['forms'])
    for name, aliases in people.items():
        assert total[name] == sum(forms[w] for w in aliases)
    size = sum(ch['chars'] for ch in results)
    if verbose:
        print(f'《{title_of_book}》  {len(results)} {unit}，{size:,} 字，检出 {sum(total.values()):,} 次', flush=True)
    return dict(title=title_of_book, unit=unit, chars=size, people=people,
                chapters=results, total=total, forms=forms, candidates=candidates)


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as file:
        csv.writer(file).writerows(rows)


def export_book(data, folder):
    unit = data['unit']
    folder.mkdir(parents=True, exist_ok=True)
    names = sorted(data['people'], key=lambda n: -data['total'].get(n, 0))
    chapters = data['chapters']
    summary = [['人物', '合计次数', '正名次数', '其他称谓次数', f'涉及{unit}数', f'首次达到峰值的{unit}序', '峰值次数']]
    aliases = [['人物', '称谓', '提及次数']]
    for name in names:
        series = [ch['counts'].get(name, 0) for ch in chapters]
        total, direct = sum(series), data['forms'].get(name, 0)
        peak = max(series)
        summary.append([name, total, direct, total-direct, sum(x > 0 for x in series),
                        series.index(peak)+1 if peak else '', peak])
        for word in data['people'][name]:
            aliases.append([name, word, data['forms'].get(word, 0)])
    matrix = [[unit+'序', '标题', '正文汉字数'] + names]
    for i, ch in enumerate(chapters, 1):
        title = ch['title']
        if title.startswith(('=', '+', '-', '@')):
            title = "'" + title   # 自带的回目只作为表格文本
        matrix.append([i, title, ch['chars']] + [ch['counts'].get(n, 0) for n in names])
    write_csv(folder / '人物排行.csv', summary)
    write_csv(folder / '称谓明细.csv', aliases)
    write_csv(folder / f'逐{unit}统计.csv', matrix)


def compare(books, folder):
    rows = [['姓名']]
    for book in books:
        rows[0].extend(book['title'] + label for label in ['正名', '合计', '每万字合计'])
    for name in books[0]['people']:
        row = [name]
        for book in books:
            total = book['total'][name]
            rate = total * 10000 / book['chars'] if book['chars'] else 0
            row.extend([book['forms'][name], total, f'{rate:.2f}'])
        rows.append(row)
    write_csv(folder / '两书对照.csv', rows)
    samples = [['书名', '位置', '标题', '候选', '前后文（未纳入统计）']]
    for book in books:
        samples.extend(book['candidates'])
    write_csv(folder / '单字待核.csv', samples)


def excerpts(books):
    # 选段在 cases.json 中指定，按先后次序核对原文。
    cases = json.loads((BASE / 'data' / 'cases.json').read_text(encoding='utf-8'))
    for case in cases:
        for book, example in zip(books, case['sources']):
            ch = book['chapters'][example['number'] - 1]
            body = ''.join(ch['lines']).replace(' ', '')
            for part in example['quotes']:
                before, found, body = body.partition(part)
                if not found:
                    raise ValueError('找不到原文，请核对数据：' + part)
    return cases


def export(books, folder):
    for book in books:
        export_book(book, folder / book['title'])
    cases = []
    if len(books) == 2:
        if books[0]['people'].keys() != books[1]['people'].keys():
            raise ValueError('请检查两份词表的正名是否一致。')
        compare(books, folder)
        cases = excerpts(books)
    # 待核单字只写入 CSV，网页只装入本次的正式统计。
    data = dict(books=[{k: v for k, v in b.items() if k != 'candidates'} for b in books],
                cases=cases)
    template = (BASE / 'report.html').read_text(encoding='utf-8')
    template = template.replace('__ART__', (BASE / 'landscape.svg').read_text(encoding='utf-8'))
    template = template.replace('__JS__', (BASE / 'report.js').read_text(encoding='utf-8'))
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    page = folder / '三国对读.html'
    page.write_text(template.replace('__BOOK_DATA__', payload), encoding='utf-8')
    return page


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', nargs='?', type=Path, default=BOOK, help='简体中文 UTF-8 文本')
    parser.add_argument('--out', type=Path, help='指定输出文件夹')
    parser.add_argument('--pick', action='store_true', help='用 tkinter 选择文本文件')
    parser.add_argument('--open', action='store_true', help='完成后在浏览器查看')
    parser.add_argument('--demo', metavar='句子', help='只打印这一句的分词和人物计数')
    args = parser.parse_args()
    if args.demo is not None:
        row = build(args.demo)['chapters'][0]
        print('分词结果 →', ' / '.join(' '.join(row['lines']).split()))
        print('人物计数 →', dict(row['counts']))
        return
    if args.pick:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        selected = filedialog.askopenfilename(title='选择简体中文 UTF-8 小说', filetypes=[('文本', '*.txt')])
        root.destroy()
        if not selected:
            return
        args.book = Path(selected)
    is_default = args.book.resolve() == BOOK
    novel = build(args.book.read_text(encoding='utf-8-sig'), verbose=is_default)
    books = [novel]
    if is_default:
        history = build(RECORDS.read_text(encoding='utf-8'), history=True, verbose=True)
        books.append(history)
        if [len(book['chapters']) for book in books] != [120, 65]:
            raise ValueError('请检查内置文本，预期 120 回和 65 卷。')
        for name in ['刘备', '曹操', '诸葛亮']:
            print(f"{name}   演义 {novel['total'][name]:>5} 次    三国志 {history['total'][name]:>5} 次")
    else:
        novel['title'] = '自选文本'
    folder = args.out or BASE / ('results' if is_default else 'results_custom')
    page = export(books, folder)
    print('已写入', folder.name + '/' + page.name, '和 CSV 统计表')
    if args.open:
        webbrowser.open(page.resolve().as_uri())


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, ImportError) as ex:
        sys.exit('运行失败：' + str(ex))
