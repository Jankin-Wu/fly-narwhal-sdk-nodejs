import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkCronExpression,
  CronExpression,
  CronFieldKind,
  CronFormatError,
  describeCronExpression,
} from '../dist/src/index.js';

test('parses six- and seven-field expressions', () => {
  const six = CronExpression.parse('0 0 3 * * ?');
  assert.equal(six.fields.length, 6);
  assert.equal(six.hasYear, false);
  assert.equal(six.year, undefined);
  assert.equal(six.second.value, 0);
  assert.equal(six.minute.value, 0);
  assert.equal(six.hour.value, 3);

  const seven = CronExpression.parse('0 0 0 1 1 ? 2027');
  assert.equal(seven.fields.length, 7);
  assert.equal(seven.hasYear, true);
  assert.equal(seven.year.value, 2027);
  assert.equal(seven.month.kind, CronFieldKind.Month);
});

test('accepts Quartz special characters per field', () => {
  for (const expression of [
    '0 0 0 L * ?',
    '0 0 0 15W * ?',
    '0 0 0 ? * 2#1',
    '0 0 0 ? * 6L',
    '0 0/30 9-17 * * ?',
    '*/5 * * * * ?',
    '0 0,15,30 * * * ?',
  ]) {
    assert.equal(CronExpression.isValid(expression), true, expression);
  }
});

test('rejects out-of-range values and wrong shapes', () => {
  for (const expression of [
    '',
    '   ',
    'not a cron',
    '0 0',
    '0 61 * * * ?',
    '0 0 24 * * ?',
    '0 0 0 32 * ?',
    '0 0 0 ? * 8',
    '0 0 0 ? * 2#6',
    '0 0 0 ? * 2#0',
    '0 0 0 ? * 2#1 1999',
    '0 0 */0 * * ?',
    '0 0 5-3 * * ?',
    '0 0 0 L ? *',
    '0 0 0 ? * L',
  ]) {
    assert.equal(CronExpression.isValid(expression), false, expression);
  }
});

test('enforces day-of-month / day-of-week mutual exclusion', () => {
  assert.equal(CronExpression.isValid('0 0 3 * * ?'), true);
  assert.equal(CronExpression.isValid('0 0 3 ? * 2'), true);
  assert.equal(CronExpression.isValid('0 0 3 * * *'), false);
  assert.equal(CronExpression.isValid('0 0 3 ? * ?'), false);
  const check = checkCronExpression('0 0 3 * * *');
  assert.equal(check.valid, false);
  assert.match(check.reason, /exactly one of/);
});

test('tryParse returns null while parse throws with field detail', () => {
  assert.equal(CronExpression.tryParse('0 61 * * * ?'), null);
  assert.throws(() => CronExpression.parse('0 61 * * * ?'), CronFormatError);
  try {
    CronExpression.parse('0 61 * * * ?');
    assert.fail('expected CronFormatError');
  } catch (error) {
    assert.ok(error instanceof CronFormatError);
    assert.equal(error.message, 'invalid minute field "61"');
    assert.equal(error.expression, '0 61 * * * ?');
  }
});

test('describes common shapes in Chinese', () => {
  assert.equal(describeCronExpression('0 0 3 * * ?'), '每天 03:00');
  assert.equal(describeCronExpression('0/10 * * * * ?'), '每 10 秒');
  assert.equal(describeCronExpression('0 0/20 * * * ?'), '每 20 分钟');
  assert.equal(describeCronExpression('0 0 0/3 * * ?'), '每 3 小时');
  assert.equal(describeCronExpression('0 0 18 ? * 2'), '每周周一 18:00');
  assert.equal(describeCronExpression('0 0 9 1 * ?'), '每月 1 号 09:00');
  assert.equal(describeCronExpression('0 0 9 1,15 * ?'), '每月 1、15 号 09:00');
});

test('returns null for uncovered shapes and invalid input', () => {
  for (const expression of [
    '*/10 * * * * ?',
    '0 0 */3 * * ?',
    '0 0 0 ? * 2#1',
    '0 0 0 ? * 6L',
    '0 0/30 9-17 * * ?',
    '0 0 0 1 1 ? 2027',
    'not a cron',
  ]) {
    assert.equal(describeCronExpression(expression), null, expression);
  }
});

test('validation result carries the description when available', () => {
  const check = checkCronExpression('0 0 3 * * ?');
  assert.equal(check.valid, true);
  assert.equal(check.description, '每天 03:00');
  assert.ok(check.expression);
});
