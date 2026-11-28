const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const html = readFileSync(process.env.METER_HTML || path.join(__dirname, '../../index.html'), 'utf8');
const fields = ['title', 'author', 'reviewCount', 'targetReviews'];
const book = ['架空図書・月灯りの目録', '架空 葉子', '25', '100'];
const upperLimit = /(?:10万|100,?000).*以[下内]/;

function openPage(t, saved = {}) {
  const { window } = new JSDOM(html, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      for (const [key, value] of Object.entries(saved)) window.localStorage.setItem(key, value);
    },
  });
  t.after(() => window.close());
  return window;
}

function enter(page, id, value) {
  const input = page.document.getElementById(id);
  input.focus();
  input.value = value;
  input.dispatchEvent(new page.Event('input', { bubbles: true }));
  input.dispatchEvent(new page.Event('change', { bubbles: true }));
}

function save(page) {
  const doc = page.document;
  const button = [...doc.querySelectorAll('button')].find(button => button.textContent.trim() === '💾 保存');
  const previous = new Set(doc.querySelectorAll('.toast'));
  button.focus();
  button.click();
  return [...doc.querySelectorAll('.toast')].filter(toast => !previous.has(toast)).map(toast => ({
    title: toast.querySelector('.toast-title').textContent,
    message: toast.querySelector('.toast-message').textContent,
  }));
}

function values(page) {
  return fields.map(id => page.document.getElementById(id).value);
}

function withSavedBook(t) {
  const page = openPage(t);
  assert.deepEqual(values(page), ['', '', '0', '']);
  fields.forEach((id, i) => enter(page, id, book[i]));
  assert.deepEqual(save(page).map(toast => toast.title), ['保存完了']);
  const restored = openPage(t, { ...page.localStorage });
  assert.deepEqual(values(restored), book);
  return restored;
}

// null means the attempted save must leave the entire previous storage record intact.
for (const [input, expected] of [
  ['100', '100'], ['100001', null], ['100000', '100000'], ['1', '1'],
  ['', ''], ['0', ''], ['-1', '-1'], ['100000.1', null],
  ['1.00001e5', null], ['200001e-1', '20000'],
]) {
  test(`saving goal ${JSON.stringify(input)} and reopening settings`, t => {
    const page = withSavedBook(t);
    const previous = { ...page.localStorage };
    enter(page, 'targetReviews', input);
    const notices = save(page);
    if (expected === null) {
      assert.deepEqual(notices.map(toast => toast.title), ['入力エラー']);
      assert.match(notices[0].message, upperLimit);
      assert.deepEqual({ ...page.localStorage }, previous);
    } else {
      assert.deepEqual(notices.map(toast => toast.title), ['保存完了']);
    }
    const reopened = openPage(t, { ...page.localStorage });
    assert.deepEqual(values(reopened), [...book.slice(0, 3), expected ?? '100']);
  });
}

function isVisible(element) {
  for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
    const style = ancestor.ownerDocument.defaultView.getComputedStyle(ancestor);
    if (ancestor.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

test('an over-limit goal can be corrected from the focused field and saved', t => {
  const page = withSavedBook(t);
  const goal = page.document.getElementById('targetReviews');
  enter(page, goal.id, '100001');
  assert.deepEqual(save(page).map(toast => toast.title), ['入力エラー']);
  assert.equal(page.document.activeElement.id, goal.id, 'return focus to the over-limit goal');
  assert.equal(goal.getAttribute('aria-invalid'), 'true');
  const ids = ['aria-describedby', 'aria-errormessage'].map(name => goal.getAttribute(name) || '').join(' ');
  const error = ids.trim().split(/\s+/).map(id => page.document.getElementById(id))
    .find(el => el && isVisible(el) && upperLimit.test(el.textContent));
  assert.ok(error, 'show the upper limit in an error message linked to the goal field');

  enter(page, goal.id, '250');
  assert.deepEqual(save(page).map(toast => toast.title), ['保存完了']);
  assert.notEqual(goal.getAttribute('aria-invalid'), 'true');
  const currentError = page.document.getElementById(error.id);
  assert.ok(!currentError || !isVisible(currentError) || !currentError.textContent.trim(),
    'clear the field error after a successful correction');
  assert.deepEqual(values(openPage(t, { ...page.localStorage })), [...book.slice(0, 3), '250']);
});
