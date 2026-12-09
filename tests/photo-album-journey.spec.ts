import { expect, test, type Page } from '@playwright/test';

async function openFixture(page: Page) {
  await page.route('**/journey-*.jpg', route => {
    const id = Number(route.request().url().match(/journey-(\d+)/)?.[1]);
    return route.fulfill({ path: id % 2 ? 'tests/fixtures/pet-dog.jpg' : 'tests/fixtures/pet-cat.jpg', contentType: 'image/jpeg' });
  });
  await page.addInitScript(() => {
    const records = Array.from({ length: 13 }, (_, i) => ({
      id: i + 1, file_path: `/journey-${i + 1}.jpg`, file_type: 'image',
      title: i % 2 ? `산책 사진 ${i + 1}` : '', taken_at: i ? '2024-10-02' : '2026-12-01',
      created_at: i ? '2026-12-09 13:00:00' : '2026-12-01 13:00:00',
      width: i < 9 ? 640 : 360, height: i < 9 ? 480 : 540,
      size_bytes: 2048, rating: 0, comment: '', favorite: false, metadata_status: 'ready',
    }));
    let imported = localStorage.getItem('journey-imported') === '1';
    let albums = JSON.parse(localStorage.getItem('journey-albums') ?? '[]');
    let diaries = JSON.parse(localStorage.getItem('journey-diaries') ?? '[]');
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      convertFileSrc: (path: string) => path,
      invoke: async (command: string, args: any = {}) => {
        switch (command) {
          case 'check_android_location_setup': return { locationEnabled: true, photoLocationGranted: true };
          case 'compare_android_gallery': return { missing: 0, untracked: 0, missingCopies: 0 };
          case 'list_media': return imported ? records : records.slice(0, 1);
          case 'list_albums': return albums;
          case 'list_diary': return diaries;
          case 'choose_android_gallery':
          case 'plugin:dialog|open':
            return localStorage.getItem('journey-picker-cancelled') ? null : records.slice(1).map(record => record.file_path);
          case 'register_paths':
            imported = true;
            localStorage.setItem('journey-imported', '1');
            return records;
          case 'create_album_from_media':
            albums = [{ id: 51, title: args.title, cover_color: args.coverColor, created_at: '2026-12-09',
              items: records.filter(record => args.mediaIds.includes(record.id)) }];
            localStorage.setItem('journey-albums', JSON.stringify(albums));
            return 51;
          case 'save_diary':
            diaries = [{ ...args.entry, id: 1 }];
            localStorage.setItem('journey-diaries', JSON.stringify(diaries));
            return;
          case 'media_thumbnail': return '';
          case 'increment_media_view': return 1;
          default: return [];
        }
      },
    } });
  });
  await page.goto('/');
}

test('photo import shows older photo dates immediately, then creates an album and a linked diary', async ({ page, isMobile }, info) => {
  async function capture(name: string) {
    if (!isMobile) return;
    const path = info.outputPath(`${name}.png`);
    await page.screenshot({ path, scale: 'css' });
    await info.attach(name, { path, contentType: 'image/png' });
  }

  await openFixture(page);
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
  await expect(page.locator('.mediaTile')).toHaveCount(1);
  const picker = page.getByRole('dialog', { name: '사진·영상 가져오기', exact: true });
  const importButton = page.getByRole('button', { name: '사진·영상 가져오기', exact: true });
  const pick = () => picker.getByRole('button', { name: /^(갤러리 열기|파일 선택)$/ }).click();
  await page.evaluate(() => localStorage.setItem('journey-picker-cancelled', '1'));
  await importButton.click();
  await pick();
  await expect(picker).toBeHidden();
  await expect(page.locator('.mediaTile')).toHaveCount(1);
  await page.evaluate(() => localStorage.removeItem('journey-picker-cancelled'));

  await importButton.click();
  await expect(picker.getByRole('checkbox', { name: /가져오면서 앨범 만들기/ })).toBeInViewport();
  await capture('01-import');
  await pick();
  await expect(picker).toBeHidden();
  await expect(page.getByText('사진과 영상 12개를 가져왔습니다.')).toBeVisible();
  await expect(page.getByLabel('정렬 기준')).toHaveValue('registered-desc');
  await expect(page.locator('.mediaTile')).toHaveCount(13);
  await expect(page.locator('.mediaTile').first()).toHaveAttribute('data-media-id', '13');
  await capture('02-photos');
  await page.locator('.mediaTile').first().click();
  await expect(page.getByRole('dialog', { name: '사진 상세', exact: true })).toBeVisible();
  if (isMobile) await page.evaluate(() => window.__gamjassakBack?.());
  else await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '사진 상세', exact: true })).toBeHidden();

  await page.getByRole('button', { name: '앨범 만들기', exact: true }).click();
  await page.getByRole('button', { name: '현재 결과 전체 선택 (13개)', exact: true }).click();
  await page.getByRole('button', { name: '앨범 만들기', exact: true }).click();
  const create = page.getByRole('dialog', { name: '앨범 만들기' });
  await create.getByLabel('제목', { exact: true }).fill('함께 걸은 날');
  await create.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(page.getByText('‘함께 걸은 날’ 앨범을 만들었어요.')).toBeVisible();
  await capture('03-album-created');
  const reader = page.getByRole('dialog', { name: '앨범 전체창' });
  await page.getByRole('button', { name: '앨범 열기', exact: true }).click();
  await expect(reader.getByRole('heading', { name: '함께 걸은 날' })).toBeVisible();
  await reader.getByRole('button', { name: '내 앨범', exact: true }).click();
  await expect(reader).toBeHidden();
  await page.getByRole('button', { name: '일기 쓰기', exact: true }).click();
  const writing = page.getByRole('dialog', { name: '새 일기' });
  await expect(writing.getByLabel('앨범', { exact: true })).toHaveValue('51');
  await writing.getByLabel('제목', { exact: true }).fill('길에서 만난 친구');
  await writing.getByLabel('내용', { exact: true }).fill('산책에서 만난 친구와 함께한 날.');
  await capture('04-linked-diary');
  await writing.getByRole('button', { name: '일기 저장', exact: true }).click();
  await expect(page.getByText('일기를 저장했습니다.')).toBeVisible();

  await page.reload();
  await page.locator('.navList').getByRole('button', { name: '내 앨범', exact: true }).click();
  await page.getByRole('button', { name: '함께 걸은 날 앨범 열기', exact: true }).click();
  await expect(reader.locator('.albumJournalHeading')).toContainText('일기 1편');
  const pager = reader.getByRole('button', { name: '다음', exact: true });
  if (isMobile) {
    const help = await page.getByRole('button', { name: '현재 화면 도움말' }).boundingBox();
    const slider = await reader.getByLabel('앨범 책장 이동').boundingBox();
    expect(help).not.toBeNull();
    expect(slider!.x + slider!.width).toBeLessThanOrEqual(help!.x);
  }
  const pages: string[][] = [];
  const styles = new Set<string>();
  const capturedCounts = new Set<number>();
  while (true) {
    const photos = reader.locator('.albumPagePhoto');
    const ids = await photos.evaluateAll(elements => elements.map(element => element.getAttribute('data-media-id')!));
    if (ids.length) pages.push(ids);
    const weights = await reader.locator('.albumPageImages[data-weight]').evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.weight!));
    for (const weight of weights) styles.add(weight);
    for (const figure of await reader.locator('.albumPageImages figure').all()) {
      await expect(figure.locator('figcaption p')).toHaveText(/산책 사진|journey-\d+.jpg/);
      await expect(figure.locator('.mediaImage')).toHaveCSS('object-fit', 'contain');
    }
    if (isMobile && ids.length && !capturedCounts.has(ids.length)) {
      capturedCounts.add(ids.length);
      await reader.locator('.albumPagePhoto img').evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
      await capture(`05-album-${ids.length}-photos`);
    }
    if (await pager.isDisabled()) break;
    await pager.click();
  }
  expect(pages.flat().map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
  expect(new Set(pages.map(ids => ids.length)).size).toBeGreaterThan(1);
  expect(styles.size).toBe(2);
  await expect(reader.getByRole('article', { name: /일기.*길에서 만난 친구/ })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '사진 상세', exact: true })).toBeHidden();

  await reader.getByRole('button', { name: '내 앨범', exact: true }).click();
  await page.getByRole('button', { name: '함께 걸은 날 앨범 열기', exact: true }).click();
  await expect(reader.locator('.albumPagePhoto')).toHaveCount(pages[0].length);
  expect(await reader.locator('.albumPagePhoto').evaluateAll(elements => elements.map(element => element.getAttribute('data-media-id')))).toEqual(pages[0]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
