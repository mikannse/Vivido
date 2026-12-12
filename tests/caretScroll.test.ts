import { computeCaretCenteredScrollOffset } from '../src/utils/caretScroll';

const base = {
  inputVerticalPadding: 8,
  lineHeight: 30,
};

describe('computeCaretCenteredScrollOffset', () => {
  it('光标在可视区域下方时，返回把光标所在行移到正中的偏移', () => {
    const result = computeCaretCenteredScrollOffset({
      ...base,
      inputTop: 500,
      contentHeight: 600,
      viewportTop: 96,
      viewportHeight: 412,
      scrollOffset: 0,
    });

    // caretBottom = 500 + 600 + 8 = 1108，caretCenter = 1093
    // viewportCenter = 96 + 412 / 2 = 302，correction = 791
    expect(result.correction).toBe(791);
    expect(result.targetOffset).toBe(791);
  });

  it('完成滚动后再次计算，修正量为 0', () => {
    const result = computeCaretCenteredScrollOffset({
      ...base,
      // 滚动 791 后，输入框在窗口坐标系中上移 791
      inputTop: 500 - 791,
      contentHeight: 600,
      viewportTop: 96,
      viewportHeight: 412,
      scrollOffset: 791,
    });

    expect(result.correction).toBe(0);
    expect(result.targetOffset).toBe(791);
  });

  it('目标偏移不会小于 0（短内容位于页面顶部时不产生回弹）', () => {
    const result = computeCaretCenteredScrollOffset({
      ...base,
      inputTop: 100,
      contentHeight: 30,
      viewportTop: 96,
      viewportHeight: 600,
      scrollOffset: 0,
    });

    // caretBottom = 138，caretCenter = 123，viewportCenter = 396
    expect(result.correction).toBe(-273);
    expect(result.targetOffset).toBe(0);
  });

  it('光标在中心上方且已有滚动量时，向下回滚使其居中', () => {
    const result = computeCaretCenteredScrollOffset({
      ...base,
      inputTop: 120,
      contentHeight: 300,
      viewportTop: 96,
      viewportHeight: 412,
      scrollOffset: 500,
    });

    // caretBottom = 428，caretCenter = 413，viewportCenter = 302
    expect(result.correction).toBe(111);
    expect(result.targetOffset).toBe(611);
  });
});
