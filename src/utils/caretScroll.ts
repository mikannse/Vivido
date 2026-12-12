export interface CaretCenteredScrollParams {
  /** 输入框在窗口坐标系中的 y（measureInWindow 结果，已包含当前滚动偏移） */
  inputTop: number;
  /** TextInput 文本内容高度（onContentSizeChange 的 contentSize.height） */
  contentHeight: number;
  /** 可视区域在窗口坐标系中的 y */
  viewportTop: number;
  /** 可视区域高度（键盘弹出时已被 KeyboardAvoidingView / adjustResize 缩小） */
  viewportHeight: number;
  /** ScrollView 当前滚动偏移 */
  scrollOffset: number;
  /** 最后一行底边与输入框顶部的内边距（与 contentInput.paddingVertical 一致） */
  inputVerticalPadding: number;
  /** 正文行高（与 contentInput.lineHeight 一致） */
  lineHeight: number;
}

export interface CaretCenteredScrollResult {
  /** 需要滚动的修正量：正值向下滚，负值向上滚 */
  correction: number;
  /** 滚动后的目标偏移，不会小于 0 */
  targetOffset: number;
}

/**
 * 计算把光标所在行滚动到可视区域垂直中央所需的目标偏移。
 *
 * 仅适用于光标位于正文末尾的场景：此时光标底边等于内容底部，
 * 可以直接由 contentSize 精确推算，无需解析文本排版。
 */
export const computeCaretCenteredScrollOffset = ({
  inputTop,
  contentHeight,
  viewportTop,
  viewportHeight,
  scrollOffset,
  inputVerticalPadding,
  lineHeight,
}: CaretCenteredScrollParams): CaretCenteredScrollResult => {
  const caretBottom = inputTop + contentHeight + inputVerticalPadding;
  const caretCenterY = caretBottom - lineHeight / 2;
  const viewportCenterY = viewportTop + viewportHeight / 2;
  const correction = caretCenterY - viewportCenterY;

  return {
    correction,
    targetOffset: Math.max(0, scrollOffset + correction),
  };
};
