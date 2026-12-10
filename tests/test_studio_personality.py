import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'local-ai/own'))
from neural import OwnWordNet
from personality import DEFAULT_TRAITS, example_weight, import_profile, validate_profile
from studio_notebook import Notebook
from examples import normalize_example
from train import corpus, tier, words


class PersonalityChecks(unittest.TestCase):
    def test_text_and_json_import_validate_without_discarding_unspecified_fields(self):
        original = validate_profile({'description': '조용해요.', 'traits': {'세심함': 9}})
        loaded = import_profile('말투.TXT', '\ufeff무뚝뚝한 친구\n무심함: 8', original)
        self.assertEqual((loaded['description'], loaded['traits']['care'], loaded['traits']['aloofness']), ('무뚝뚝한 친구', 9, 8))
        self.assertEqual(import_profile('traits.json', '{"traits":{"친절함":1}}', loaded)['traits']['kindness'], 1)
        for filename, content in [('x.json', '{"traits":{"친절함":true}}'), ('x.txt', '세심함: 11'), ('x.json', '{}')]:
            with self.assertRaises(ValueError):
                import_profile(filename, content, original)
        self.assertEqual(original['traits']['aloofness'], 5)
        notes = import_profile('참고.md', '매우 다정하지만 무심하지 않다. 꼼꼼한 친구.\n- 세심함: 6', original)
        self.assertEqual((notes['traits']['kindness'], notes['traits']['aloofness'], notes['traits']['care']), (9, 2, 6))

    def test_strength_changes_gradient_and_is_scoped_to_matching_lines_and_character(self):
        profile = {'gomi': {'traits': DEFAULT_TRAITS.copy()}}
        row = {'characterId': 'gomi', 'reply': '고마워.'}
        weights = []
        for level in range(1, 11):
            profile['gomi']['traits']['kindness'] = level
            weights.append(example_weight(row, profile))
        self.assertEqual(weights, sorted(set(weights)))
        self.assertEqual(weights[4], 1)
        self.assertEqual(example_weight({**row, 'characterId': 'apple'}, profile), 1)
        self.assertEqual(example_weight({**row, 'styleTrait': 'care'}, profile), 1)
        model = OwnWordNet(8, 2, embedding=2, hidden=5)
        x = np.zeros((2, 4), dtype=int)
        f = np.ones((2, 1), dtype=int)
        y = np.array([4, 5])
        _, baseline = model.loss_and_gradients(x, f, y)
        _, weighted = model.loss_and_gradients(x, f, y, np.array([weights[-1], 1.]))
        self.assertLess(weighted['output.bias'][4], baseline['output.bias'][4])

    def test_comfort_trait_imports_saves_as_a_dialogue_tag_and_changes_weight(self):
        legacy = {'traits': {'kindness': 8}}
        self.assertEqual(validate_profile(legacy)['traits']['seeksComfort'], 5)
        txt = import_profile('profile.txt', '어리광·의지: 9', legacy)
        self.assertEqual(txt['traits']['seeksComfort'], 9)
        self.assertEqual(txt['traits']['kindness'], 8)
        profile = import_profile('profile.json', '{"traits":{"의지함":2}}', txt)
        self.assertEqual(profile['traits']['seeksComfort'], 2)
        row = normalize_example({'characterId': 'gomi', 'action': 'touch',
                                 'reply': '조금만 더 곁에 있어 줘.', 'styleTrait': 'seeksComfort'}, {'gomi'})
        self.assertEqual(row['styleTrait'], 'seeksComfort')
        self.assertGreater(example_weight(row, {'gomi': txt}), 1)
        self.assertLess(example_weight(row, {'gomi': profile}), 1)
        self.assertGreater(example_weight({k: v for k, v in row.items() if k != 'styleTrait'}, {'gomi': txt}), 1)

    def test_irritability_is_a_style_weight_separate_from_mood(self):
        neutral = validate_profile({'traits': {'aloofness': 8}})
        self.assertEqual(neutral['traits']['irritability'], 5)
        irritated = import_profile('profile.txt', '짜증남: 9', neutral)
        self.assertEqual(irritated['traits']['irritability'], 9)
        row = normalize_example({'characterId': 'gomi', 'action': 'touch', 'mood': 'calm',
                                 'reply': '그만 좀 불러.', 'styleTrait': 'irritability'}, {'gomi'})
        self.assertEqual(row['mood'], 'calm')
        self.assertEqual(row['styleTrait'], 'irritability')
        self.assertEqual(example_weight(row, {'gomi': neutral}), 1)
        self.assertGreater(example_weight(row, {'gomi': irritated}), 1)
        untagged = {key: value for key, value in row.items() if key != 'styleTrait'}
        self.assertGreater(example_weight(untagged, {'gomi': irritated}), 1)
        self.assertEqual(example_weight({**untagged, 'mood': 'irritated', 'reply': '내가 왔어.'},
                                        {'gomi': irritated}), 1)

    def test_play_actions_keep_existing_scenes_and_add_character_specific_games(self):
        import studio

        gomi_games = ['play-which-hand', 'play-tug', 'play-hide-and-seek']
        self.assertEqual(studio.PLAY_ACTIONS['gomi'], ['play', *gomi_games])
        self.assertEqual(studio.PLAY_ACTIONS['apple'], ['janggi'])
        self.assertIn('sprout-clap', studio.PLAY_ACTIONS['potato'])
        self.assertIn('play-cup-stacking', studio.PLAY_ACTIONS['potato'])
        self.assertNotIn('play-tug', studio.PLAY_ACTIONS['potato'])
        for target, model in studio.MODEL_FILES.items():
            for char, actions in studio.available_actions(target, model).items():
                self.assertTrue(set(studio.PLAY_ACTIONS[char]).issubset(actions))
                if char != 'apple':
                    self.assertTrue(any(game.startswith('play-') for game in studio.PLAY_ACTIONS[char]))

    def test_five_levels_and_legacy_model_boundaries(self):
        for char in ['gomi', 'apple', 'potato']:
            values = [tier({'characterId': char, 'affection': a}, True) for a in (19,20,29,30,59,60,89,90,100)]
            self.assertEqual(values, ['distant','reserved','reserved','familiar','familiar','close','close','bonded','bonded'])
        self.assertEqual(tier({'characterId':'apple','affection':95}), 'close')

    def test_studio_preserves_explicit_short_gomi_replies_at_low_affection(self):
        base = {'characterId': 'gomi', 'action': 'touch', 'affection': 0}
        replies = ['?', '....', '.......?', '왜', '내가.... 너랑 왜...?']
        rows = [normalize_example({**base, 'reply': reply}, {'gomi'}) for reply in replies]
        self.assertEqual([row['reply'] for row in rows], replies)
        self.assertEqual(words(rows[-1], True), ['내가', '....', '너랑', '왜', '...?'])
        with tempfile.TemporaryDirectory() as path:
            source = Path(path) / 'extra.jsonl'
            source.write_text(''.join(json.dumps(row) + '\n' for row in rows), encoding='utf-8')
            for studio in (True, False):
                trained = corpus(source, Path(path) / 'corpus.json', studio)
                added = [row['reply'] for row in trained if row['authorship'] == 'user-added-own-training']
                self.assertEqual(added, replies if studio else [])

    def test_reopen_per_character_storage_and_rescore_exact_model_output(self):
        with tempfile.TemporaryDirectory() as path:
            db = Notebook(Path(path))
            db.save_profile('gomi', {'traits': {'kindness': 8}}, 0)
            db.save_draft('shared', [], 0)
            with self.assertRaises(ValueError):
                db.save_profile('gomi', {}, 0)
            with self.assertRaises(ValueError):
                db.save_draft('shared', [], 0)
            scene = {'characterId':'gomi','action':'treat'}
            first = db.generated('run-a', scene, '간식이야?')
            changed = db.generated('run-b', scene, '간식이야?')
            self.assertNotEqual(first['id'], changed['id'])
            for score in range(1, 6):
                db.rate(first['id'], score)
            reopened = Notebook(Path(path))
            self.assertEqual(reopened.history('gomi')[0]['score'], 5)
            self.assertEqual(len(reopened.history('gomi')), 1)
            self.assertFalse(reopened.history('apple'))
            self.assertEqual(reopened.generated('run-a', scene, '간식이야?')['score'], 5)
            self.assertEqual(reopened.profiles()['gomi']['traits']['kindness'], 8)
            self.assertEqual(reopened.drafts()['shared']['revision'], 1)
            with self.assertRaises(ValueError):
                db.rate('unknown', 2)
