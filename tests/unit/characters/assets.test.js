import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHARACTERS, POSES, SIDE_POSES } from '../../../src/shared/characters.js';

const dir = (id) => resolve(import.meta.dirname, '../../../assets/characters', id);

test('ready=true 인 동물은 8개 포즈 그림이 모두 있다 (빠지면 게임에서 그림이 깨진다)', () => {
  for (const c of CHARACTERS.filter((x) => x.ready)) {
    for (const pose of POSES) assert.ok(existsSync(`${dir(c.id)}/${pose}.webp`), `${c.id}/${pose}.webp`);
  }
});

test('side=true 인 동물은 옆모습 포즈 그림이 모두 있다', () => {
  for (const c of CHARACTERS.filter((x) => x.ready && x.side)) {
    for (const pose of SIDE_POSES) assert.ok(existsSync(`${dir(c.id)}/side-${pose}.webp`), `${c.id}/side-${pose}.webp`);
  }
});
