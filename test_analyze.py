"""在项目文件夹中运行 python3 -B -m unittest -v。"""
import csv
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from analyze import (BOOK, NAMES, HISTORY_NAMES, RECORDS, analyze_chapter, build, export, read_names,
                     split_book, tokenizer)


class SmallExamples(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        _, cls.owner = read_names(NAMES)
        cls.cutter = tokenizer(cls.owner)

    def run_line(self, line):
        return analyze_chapter('测试', line, self.cutter, self.owner)

    def test_merge(self):
        ch = self.run_line('玄德与孔明同席，刘备问计于诸葛亮。')
        self.assertEqual(ch['counts'], {'刘备': 2, '诸葛亮': 2})
        self.assertEqual(len(ch['forms']), 4)

    def test_long_name(self):
        ch = self.run_line('刘玄德与诸葛孔明。')
        self.assertEqual(ch['forms'], {'刘玄德': 1, '诸葛孔明': 1})

    def test_cut_and_place_names(self):
        ch = self.run_line('玄德闻之，孔明笑曰。卧龙冈与武侯祠。')
        self.assertEqual(ch['forms'], {'玄德': 1, '孔明': 1})

    def test_avoid_single_char(self):
        self.assertFalse(self.run_line('操曰，丞相笑而不答。')['counts'])

    def test_headings_and_missing_input(self):
        self.assertEqual(split_book('题记\n第一回：刘备\n曹操。\n第一○○回 孔明\n张飞。'),
                         [('刘备', '曹操。'), ('孔明', '张飞。')])
        self.assertEqual(split_book('短句'), [('导入文本', '短句')])
        for value in ['', '第一回：只有标题']:
            with self.assertRaises(ValueError):
                split_book(value)

    def test_bad_name_table(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / 'names.txt'
            f.write_text('刘备 玄德\n曹操 玄德', encoding='utf8')
            with self.assertRaises(ValueError):
                read_names(f)


    def test_two_names_one_person(self):
        ch = self.run_line('伏龙正是诸葛孔明。')
        self.assertEqual(ch['forms'], {'伏龙': 1, '诸葛孔明': 1})
        self.assertEqual(ch['counts'], {'诸葛亮': 2})


class BookChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.novel = build(BOOK.read_text(encoding='utf8'))
        cls.history = build(RECORDS.read_text(encoding='utf8'), history=True)

    def test_all_chapters(self):
        for data, path, length, size, hits in [
            (self.novel, NAMES, 120, 482511, 14010),
            (self.history, HISTORY_NAMES, 65, 369265, 3880),
        ]:
            self.assertEqual(len(data['chapters']), length)
            self.assertEqual(data['chars'], size)
            _, owner = read_names(path)
            check = Counter()
            for c in data['chapters']:
                tokens = [t for line in c['lines'] for t in line.split()
                          if t in owner and t not in c['excluded']]
                self.assertEqual(Counter(tokens), c['forms'])
                self.assertEqual(Counter(owner[t] for t in tokens), c['counts'])
                check.update(c['counts'])
            self.assertEqual(check, data['total'])
            self.assertEqual(sum(check.values()), hits)
        self.assertIn('驱巨兽', self.novel['chapters'][89]['title'])
        self.assertEqual(self.novel['chapters'][36]['counts']['诸葛亮'], 42)

    def test_names_by_volume(self):
        ch = self.history['chapters']
        self.assertIn('胡昭，字孔明', ''.join(ch[10]['lines']).replace(' ', ''))
        self.assertEqual(ch[10]['forms']['孔明'], 0)
        self.assertEqual(ch[34]['forms']['孔明'], 2)
        self.assertEqual(ch[32]['forms']['太祖'], 0)
        self.assertEqual(ch[53]['forms']['大桥'], 1)
        self.assertEqual(ch[46]['forms']['大桥'], 0)
        self.assertEqual(self.history['forms']['貂蝉'], 0)

    def test_totals_and_samples(self):
        self.assertEqual(self.novel['forms']['孔明'], 1667)
        self.assertEqual(self.novel['forms']['伏龙'], 11)
        self.assertEqual(self.novel['total']['诸葛亮'], 1906)
        self.assertEqual(self.history['forms']['曹操'], 27)
        self.assertEqual(self.history['forms']['太祖'], 1020)
        self.assertEqual(self.history['total']['曹操'], 1301)
        self.assertEqual(len(self.novel['candidates']), 290)
        self.assertEqual(len(self.history['candidates']), 8)
        self.assertTrue(any('吾立此军' in r[-1] for r in self.history['candidates']))

    def test_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            page = export([self.novel, self.history], folder)
            self.assertNotIn('__BOOK_DATA__', page.read_text(encoding='utf8'))
            for f, rows in [('两书对照', 70), ('单字待核', 298),
                            ('三国演义/逐回统计', 120), ('三国志/逐卷统计', 65),
                            ('三国志/称谓明细', 158), ('三国演义/称谓明细', 176)]:
                with (folder / (f+'.csv')).open(encoding='utf-8-sig') as file:
                    self.assertEqual(len(list(csv.reader(file))), rows+1)

    def test_short_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = build('孔明笑曰。')
            page = export([data], Path(tmp))
            self.assertIn('孔明', page.read_text(encoding='utf8'))
            self.assertFalse((Path(tmp) / '两书对照.csv').exists())


if __name__ == '__main__':
    unittest.main()
