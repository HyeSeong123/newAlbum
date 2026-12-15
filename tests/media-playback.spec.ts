import { expect, test, type Page } from '@playwright/test';

function silentWav() {
  const sampleRate = 8000;
  const samples = sampleRate * 10;
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples * 2, 40);
  return bytes;
}

test('audio imports without a MIME type and keeps player keys inside the current recording', async ({ page }) => {
  await page.goto('/');
  await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(['silence.wav', 'other.wav'].map((name) => ({ name, mimeType: '', buffer: silentWav() })));
  await expect(input).toHaveValue('');
  await page.getByRole('button', { name: 'silence.wav 상세보기', exact: true }).click();
  const detail = page.getByRole('dialog', { name: '사진 상세' });
  const audio = detail.locator('audio');
  await expect(audio).toHaveAttribute('controls', '');
  await expect(audio).toHaveAttribute('src', /^blob:/);
  await audio.evaluate((element: HTMLAudioElement) => element.play());
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
  await audio.press('ArrowRight');
  await expect(detail.locator('.detailFileName')).toHaveText('silence.wav');
  await detail.getByTitle('즐겨찾기', { exact: true }).click();
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(false);

  const previousPlayer = await audio.elementHandle();
  await detail.getByTitle('다음', { exact: true }).click();
  await expect(detail.locator('.detailFileName')).toHaveText('other.wav');
  expect(await previousPlayer!.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
  await audio.evaluate((element: HTMLAudioElement) => element.play());
  const closingPlayer = await audio.elementHandle();
  await detail.getByTitle('닫기', { exact: true }).click();
  await expect(detail).toHaveCount(0);
  expect(await closingPlayer!.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
});

test('unsupported video data shows recovery guidance and can be retried', async ({ page }) => {
  await page.goto('/');
  await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'damaged.MP4', mimeType: '', buffer: Buffer.from('invalid video fixture') });
  await page.getByRole('button', { name: 'damaged.MP4 상세보기', exact: true }).click();
  const detail = page.getByRole('dialog', { name: '사진 상세' });
  await expect(detail.getByRole('status')).toContainText('영상을 재생할 수 없습니다.');
  await detail.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(detail.getByRole('status')).toContainText('파일 위치와 재생 가능한 형식인지 확인해 주세요.');
  await detail.getByTitle('닫기', { exact: true }).click();
  await expect(page.locator('.mediaTile')).toHaveCount(1);
});


test('valid MP4 starts, seeks and pauses when the detail closes', async ({ page }) => {
  await page.goto('/');
  await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles('tests/fixtures/playback.mp4');
  await page.getByRole('button', { name: 'playback.mp4 상세보기', exact: true }).click();
  const detail = page.getByRole('dialog', { name: '사진 상세' });
  const video = detail.locator('video');
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate((el: HTMLVideoElement) => el.play());
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.3);
  await video.evaluate((el: HTMLVideoElement) => { el.pause(); el.currentTime = 6; });
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => !el.seeking && el.readyState >= 2)).toBe(true);
  await video.evaluate((el: HTMLVideoElement) => el.play());
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(6.3);
  const player = await video.elementHandle();
  await detail.getByTitle('닫기', { exact: true }).click();
  expect(await player!.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);
});

const registeredClipSource = /\/(registered-clip\.mp4|abcdef\/1)$/;

async function mockRegisteredClip(page: Page, metadata: { width: number | null; height: number | null; duration: number | null }) {
  await page.route(registeredClipSource, route => route.fulfill({ contentType: 'video/mp4', path: 'tests/fixtures/playback.mp4' }));
  await page.addInitScript((metadata) => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      convertFileSrc: (path: string) => path,
      invoke: async (command: string, args?: { id: number; width: number | null; height: number | null; duration: number | null }) => {
        if (command === 'list_media') return [{
          id: 1, file_path: '/registered-clip.mp4', file_type: 'video', size_bytes: 73668,
          taken_at: null, comment: '', favorite: false, rating: 0, metadata_status: 'ready',
          ...metadata, ...JSON.parse(sessionStorage.getItem('saved-clip-metadata') ?? '{}'),
        }];
        if (command === 'media_playback_source') return `${location.origin}/abcdef/1`;
        if (command === 'save_video_metadata') {
          if (args?.id !== 1) throw new Error('Video metadata must target the registered clip');
          const { width, height, duration } = args;
          sessionStorage.setItem('saved-clip-metadata', JSON.stringify({ width, height, duration }));
          return;
        }
        return [];
      },
    } });
  }, metadata);
  return async () => {
    await page.goto('/');
    await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
    await page.getByRole('button', { name: 'registered-clip.mp4 상세보기', exact: true }).click();
    return page.getByRole('dialog', { name: '사진 상세' });
  };
}

test('legacy registered video details recover and save real decoded metadata', async ({ page, isMobile }) => {
  const openClip = await mockRegisteredClip(page, { width: null, height: null, duration: null });
  const detail = await openClip();
  const resolution = detail.locator('.photoMetadata div').filter({ hasText: '해상도' });
  const duration = detail.locator('.photoMetadata div').filter({ hasText: '재생 시간' });
  await expect.poll(() => detail.locator('video').evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2);
  await expect(duration.locator('dd')).toHaveText('00:10');
  if (!isMobile) await expect(resolution.locator('dd')).toHaveText('256 × 144');
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('saved-clip-metadata') ?? 'null')))
    .toEqual({ width: 256, height: 144, duration: 10 });

  await page.route(registeredClipSource, route => route.abort());
  await openClip();
  await expect(detail.getByText('영상을 재생할 수 없습니다.', { exact: true })).toBeVisible();
  await expect(duration.locator('dd')).toHaveText('00:10');
  if (!isMobile) await expect(resolution.locator('dd')).toHaveText('256 × 144');
});

test('registered video details preserve stored metadata when playback decodes different values', async ({ page, isMobile }) => {
  const openClip = await mockRegisteredClip(page, { width: 320, height: 180, duration: 12 });
  const detail = await openClip();
  await expect.poll(() => detail.locator('video').evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2);
  await expect(detail.locator('.photoMetadata div').filter({ hasText: '재생 시간' }).locator('dd')).toHaveText('00:12');
  if (!isMobile) await expect(detail.locator('.photoMetadata div').filter({ hasText: '해상도' }).locator('dd')).toHaveText('320 × 180');
  expect(await page.evaluate(() => sessionStorage.getItem('saved-clip-metadata'))).toBeNull();
});

test('mobile video details scroll the full duration value above Help', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone-sized detail inspector');
  const openClip = await mockRegisteredClip(page, { width: null, height: null, duration: null });
  const detail = await openClip();
  const duration = detail.locator('.photoMetadata div').filter({ hasText: '재생 시간' }).locator('dd');
  const help = page.getByRole('button', { name: '현재 화면 도움말', exact: true });
  await expect(duration).toHaveText('00:10');
  await expect(help).toBeVisible();
  await detail.locator('.detailLayout').evaluate((layout) => { layout.scrollTop = layout.scrollHeight; });
  await expect(duration).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const durationBounds = await duration.boundingBox();
    const helpBounds = await help.boundingBox();
    return durationBounds && helpBounds ? helpBounds.y - durationBounds.y - durationBounds.height : -Infinity;
  }).toBeGreaterThanOrEqual(0);
});

test('Android retries a failed native source request before playing the registered video', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'mobile', 'Android WebView media routing');
  await page.route('**/abcdef/1', route => route.fulfill({ contentType: 'video/mp4', path: 'tests/fixtures/playback.mp4' }));
  await page.route('**/playback-thumbnail.jpg', route => route.fulfill({ contentType: 'image/jpeg', path: 'tests/fixtures/pet-dog.jpg' }));
  await page.addInitScript(() => {
    (window as typeof window & { playbackSourceAvailable: boolean }).playbackSourceAvailable = false;
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      convertFileSrc: () => '/playback-thumbnail.jpg',
      invoke: async (command: string) => {
        if (command === 'list_media') return [{ id: 1, file_path: '/app/imported-media-v1/playback.mp4', file_type: 'video', size_bytes: 10, comment: '', title: '', favorite: false, rating: 0 }];
        if (command === 'media_thumbnail') return '/playback-thumbnail.jpg';
        if (command === 'media_playback_source') {
          if (!(window as typeof window & { playbackSourceAvailable: boolean }).playbackSourceAvailable) throw new Error('Temporary source failure');
          return `${location.origin}/abcdef/1`;
        }
        return [];
      },
    } });
  });
  await page.goto('/');
  await page.locator('.navList').getByRole('button', { name: '사진 기록', exact: true }).click();
  await page.getByRole('button', { name: 'playback.mp4 상세보기', exact: true }).click();
  const detail = page.getByRole('dialog', { name: '사진 상세' });
  await expect(detail.getByRole('status')).toContainText('영상을 재생할 수 없습니다.');
  await page.evaluate(() => { (window as typeof window & { playbackSourceAvailable: boolean }).playbackSourceAvailable = true; });
  await detail.getByRole('button', { name: '다시 시도', exact: true }).click();
  const video = detail.locator('video');
  await expect(video).toHaveAttribute('src', new URL('/abcdef/1', baseURL).href);
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate((el: HTMLVideoElement) => el.play());
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.3);
});
