"""Check the local passphrase vocabulary against the original EFF data."""

import hashlib
import itertools
from pathlib import Path
import unittest


class WordlistTest(unittest.TestCase):
    def test_eff_long_list(self):
        path = Path(__file__).resolve().parents[1] / "web/items/words.js"
        words = path.read_text(encoding="utf-8").split(chr(96))[1].split()
        self.assertEqual(len(words), 7776)
        self.assertEqual(len(set(words)), 7776)
        rolls = itertools.product("123456", repeat=5)
        source = "".join(
            f"{''.join(roll)}\t{word}\n" for roll, word in zip(rolls, words)
        )
        self.assertEqual(
            hashlib.sha256(source.encode()).hexdigest(),
            "addd35536511597a02fa0a9ff1e5284677b8883b83e986e43f15a3db996b903e",
        )
