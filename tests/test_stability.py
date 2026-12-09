from pathlib import Path
import unittest

from collector import parse
from pricing import blocks_selection, issues, slot_checks
from specs import read_specs


FIXTURES = Path(__file__).resolve().parents[1] / 'docs' / 'recon' / 'shops-fixtures'


class CompatibilityTests(unittest.TestCase):
    def test_conflicting_parts_block_selection_in_both_slots(self):
        conflicts = [
            ('cpu', {'socket': 'AM5'}, 'motherboard', {'socket': 'LGA1700'}),
            ('ram', {'memory': 'DDR4'}, 'motherboard', {'memory': 'DDR5'}),
            ('motherboard', {'form': 'ATX'}, 'case', {'forms': ['mATX']}),
            ('gpu', {'length': 301}, 'case', {'length': 300}),
            ('cooler', {'height': 161}, 'case', {'height': 160}),
            ('cpu', {'socket': 'AM5'}, 'cooler', {'sockets': ['LGA1700']}),
        ]
        for first, first_specs, second, second_specs in conflicts:
            with self.subTest(first=first, second=second):
                parts = {first: {'specs': first_specs}, second: {'specs': second_specs}}
                problems = issues(parts)
                self.assertEqual(len(problems), 1)
                self.assertEqual(problems[0]['level'], 'error')
                self.assertTrue(blocks_selection(problems[0]))
                for slot in (first, second):
                    self.assertEqual(slot_checks(parts, slot), problems)
                self.assertEqual(slot_checks(parts, 'storage'), [])

    def test_gpu_length_and_cooler_height_can_equal_case_limits(self):
        parts = {
            'gpu': {'specs': {'length': 300}},
            'cooler': {'specs': {'height': 160}},
            'case': {'specs': {'length': 300, 'height': 160}},
        }
        self.assertEqual(issues(parts), [])

    def test_unknown_socket_blocks_board_but_missing_dimensions_only_warn(self):
        for first, second, first_specs, blocks in (
            ('cpu', 'motherboard', {'socket': 'AM5'}, True),
            ('gpu', 'case', {'length': 300}, False),
        ):
            with self.subTest(first=first, second=second):
                parts = {first: {'specs': first_specs}, second: {'specs': {}}}
                problems = issues(parts)
                self.assertEqual(len(problems), 1)
                self.assertEqual(problems[0]['level'], 'warning')
                self.assertEqual(blocks_selection(problems[0]), blocks)

    def test_psu_warning_starts_below_estimate(self):
        parts = {
            'cpu': {'specs': {'tdp': 110}},
            'gpu': {'specs': {'tdp': 220}},
            'psu': {'specs': {'watts': 500}},
        }
        self.assertEqual(issues(parts), [])
        parts['psu']['specs']['watts'] = 499
        problems = issues(parts)
        self.assertEqual(len(problems), 1)
        self.assertEqual(problems[0]['level'], 'warning')
        self.assertEqual(problems[0]['slots'], ['cpu', 'gpu', 'psu'])
        self.assertFalse(blocks_selection(problems[0]))

    @unittest.expectedFailure
    def test_mini_itx_form_factor_is_normalized_consistently(self):
        html = '<table><tr><th>Форм-фактор</th><td>Mini-ITX</td></tr></table>'
        parts = {
            slot: {'specs': read_specs(html, slot, '')}
            for slot in ('motherboard', 'case')
        }
        for slot in parts:
            self.assertTrue(parts[slot]['specs'])
        self.assertEqual(issues(parts), [])


class CollectorTests(unittest.TestCase):
    def test_saved_product_cards(self):
        cards = [
            ('regard/card-gpu.html', 'utf8', 'RTX 5060', 54990),
            ('compday/card-motherboard.html', 'utf8', 'B860 AORUS', 28641),
            ('kns/card-cpu.html', 'utf8', 'Ryzen 3 3200G', 4698),
            ('xcom/card-gpu.html', 'utf8', 'GeForce GT 710', 4186),
            ('nix/card-gpu.html', 'cp1251', 'AF730-1024D3L3-V3', 5072),
        ]
        for fixture, encoding, product, expected_price in cards:
            with self.subTest(fixture=fixture):
                path = FIXTURES / fixture
                name, price, in_stock = parse(path.read_text(encoding=encoding), path.parent.name)
                self.assertIn(product, name)
                self.assertEqual(price, expected_price)
                self.assertIs(in_stock, True)

    def test_card_without_price_is_rejected(self):
        with self.assertRaises(ValueError):
            parse('<h1>Карточка товара</h1>', 'regard')

    def test_explicit_out_of_stock_microdata(self):
        html = (
            '<h1>Карточка товара</h1>'
            '<meta itemprop="price" content="1500">'
            '<link itemprop="availability" href="https://schema.org/OutOfStock">'
        )
        self.assertIs(parse(html, 'compday')[2], False)

    @unittest.expectedFailure
    def test_availability_text_can_report_out_of_stock(self):
        html = (
            '<h1>Карточка товара</h1>'
            '<meta itemprop="price" content="1500">'
            '<p itemprop="availability">Нет в наличии</p>'
        )
        self.assertIs(parse(html, 'compday')[2], False)
