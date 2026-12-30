import { test, expect } from './fixtures.js';
import { sourceButton } from './support/ui.js';

const filename = 'Owned [draft](notice)+$?^{v1}|.docx';

// Controlled helper regression: these elements reproduce overlapping accessible names only.
// The existing application journeys establish real ingestion, authorization and source opening.
test('the ready-source helper ignores simultaneous extraction controls and matches filenames literally', async ({
  page,
}) => {
  await page.setContent(
    '<section aria-label="Matter sources"><ul class="source-list"></ul></section><section aria-label="Other sources"><ul class="source-list"></ul></section>',
  );
  await page.evaluate((name) => {
    const region = document.querySelector('[aria-label="Matter sources"]')!;
    const list = region.querySelector('.source-list')!;
    const addSource = (parent: Element, label: string, id: string) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.dataset.fixtureId = id;
      const title = document.createElement('strong');
      title.textContent = label;
      const metadata = document.createElement('span');
      metadata.textContent = '2.5 KB 28 Oct';
      button.append(title, metadata);
      item.append(button);
      parent.append(item);
    };
    addSource(list, name, 'ready-source');
    addSource(list, `prefix ${name}`, 'prefixed-source');
    addSource(list, `${name}.backup`, 'longer-source');
    addSource(list, `${name} (copy).docx`, 'copy-source');
    addSource(
      document.querySelector('[aria-label="Other sources"] .source-list')!,
      name,
      'other-region',
    );
    for (const parent of [region, list]) {
      const cancel = document.createElement('button');
      cancel.textContent = 'Cancel extraction';
      cancel.setAttribute('aria-label', `Cancel extraction of ${name}`);
      cancel.dataset.fixtureId = 'cancel-extraction';
      parent.append(cancel);
    }
    document.addEventListener('click', (event) => {
      const target = event.target;
      if (target instanceof Element)
        document.body.dataset.clicked = target.closest('button')?.dataset.fixtureId;
    });
  }, filename);
  await expect(sourceButton(page, filename)).toHaveCount(1);
  await expect(sourceButton(page, filename)).toHaveAttribute('data-fixture-id', 'ready-source');
  await sourceButton(page, filename).click();
  await expect(page.locator('body')).toHaveAttribute('data-clicked', 'ready-source');
  await expect(sourceButton(page, 'Owned draftnotice.docx')).toHaveCount(0);
});

test('the ready-source helper preserves ambiguity when two ready documents share the exact filename', async ({
  page,
}) => {
  await page.setContent(
    '<section aria-label="Matter sources"><ul class="source-list"><li><button><strong>Duplicate.docx</strong><span>2.5 KB 28 Oct</span></button></li><li><button><strong>Duplicate.docx</strong><span>2.5 KB 28 Oct</span></button></li></ul></section>',
  );
  await expect(sourceButton(page, 'Duplicate.docx')).toHaveCount(2);
  await expect(sourceButton(page, 'Duplicate.docx').click()).rejects.toThrow(
    /strict mode violation/u,
  );
});
