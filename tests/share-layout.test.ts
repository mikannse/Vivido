import { captureLimit, layoutJournal, PAPER } from '../src/utils/shareLayout';

function photos(...ratios: number[]) {
  return ratios.map((ratio, i) => ({ id: String(i), uri: 'file://' + i, ratio }));
}

it('puts the first photo before text and groups adjacent portraits after it', () => {
  const [page] = layoutJournal(350, 4000, ['标题'], ['正文'], photos(1.5, 2, 0.8, 0.9, 2));
  expect(
    page.rows.map((row) => (row.type === 'photos' ? row.photos.map((p) => p.id) : row.text)),
  ).toEqual(['标题', ['0'], '正文', ['1'], ['2', '3'], ['4']]);
});

it.each([1, 2, 3, 4])(
  'paginates all wrapped lines and 10 photos within the pixel budget at %ix',
  (scale) => {
    const width = 430;
    const limit = captureLimit(width, scale);
    const body = Array.from({ length: 400 }, (_, i) => (i % 8 === 0 ? '' : '段落' + i));
    const images = photos(0.75, 0.78, 1, 1.6, 1.2, 0.85, 0.85, 3, 0.75, 1.4);
    const pages = layoutJournal(width, limit, [], body, images);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      expect(page.height * scale).toBeLessThanOrEqual(7800);
      expect(page.height * width * scale ** 2).toBeLessThanOrEqual(7800000);
      expect(page.rows[0].gap).toBe(0);
    }
    const rows = pages.flatMap((p) => p.rows);
    expect(rows.flatMap((row) => (row.type === 'photos' ? row.photos : []))).toEqual(images);
    expect(rows.flatMap((row) => (row.type === 'body' ? [row.text] : []))).toEqual(body);
  },
);

it('keeps an exact fit and breaks at the next full line', () => {
  const limit = PAPER.header + PAPER.footer + PAPER.body * 2;
  const pages = layoutJournal(360, limit, [], ['1', '2', '3'], []);
  expect(pages.map((p) => p.rows.length)).toEqual([2, 1]);
});
