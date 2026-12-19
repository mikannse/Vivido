/**
 * StyledDialog 按钮布局：4 个按钮（未保存弹窗）纵向堆叠保证可读；
 * 2/3 个按钮保持既有横排布局不变。
 */
import { act } from 'react';
import { StyleSheet } from 'react-native';
import { create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import { StyledDialog } from '../src/components/StyledDialog';

type DialogButton = {
  text: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
  testID?: string;
};

let renderer: ReactTestRenderer | null = null;

const renderDialog = async (buttons: DialogButton[]): Promise<ReactTestRenderer> => {
  const holder: { current: ReactTestRenderer | null } = { current: null };
  await act(async () => {
    holder.current = create(
      <StyledDialog visible title="有未保存的更改" message="请选择" buttons={buttons} />,
    );
  });
  if (!holder.current) throw new Error('StyledDialog was not rendered');
  renderer = holder.current;
  return holder.current;
};

const containerStyle = (): Record<string, unknown> => {
  if (!renderer) throw new Error('dialog is not rendered');
  const nodes = renderer.root.findAll((node) => node.props?.testID === 'styled-dialog-buttons');
  if (nodes.length === 0) throw new Error('dialog button container not found');
  return StyleSheet.flatten(nodes[0].props.style) as Record<string, unknown>;
};

const buttonStyle = (testID: string): Record<string, unknown> => {
  if (!renderer) throw new Error('dialog is not rendered');
  const matches = renderer.root.findAll(
    (node) => node.props?.testID === testID && typeof node.props?.onPress === 'function',
  );
  const node = matches.find((item) => typeof item.type !== 'string') ?? matches[0];
  if (!node) throw new Error(`button not found: ${testID}`);
  return StyleSheet.flatten(node.props.style) as Record<string, unknown>;
};

afterEach(async () => {
  if (renderer) {
    const current = renderer;
    renderer = null;
    await act(async () => {
      current.unmount();
    });
  }
});

describe('StyledDialog 按钮布局', () => {
  it('4 个按钮（取消/放弃/存草稿退出/保存）纵向堆叠且全部可点', async () => {
    const presses: string[] = [];
    const buttons: DialogButton[] = ['取消', '放弃', '存草稿退出', '保存'].map((text, index) => ({
      text,
      testID: `btn-${index}`,
      onPress: () => presses.push(text),
      style: index === 0 ? 'cancel' : index === 1 ? 'destructive' : 'default',
    }));
    const dialog = await renderDialog(buttons);

    expect(containerStyle().flexDirection).toBe('column');

    const serialized = JSON.stringify(dialog.toJSON());
    for (const button of buttons) expect(serialized).toContain(button.text);

    for (let index = 0; index < buttons.length; index += 1) {
      const matches = dialog.root.findAll(
        (node) =>
          node.props?.testID === `btn-${index}` && typeof node.props?.onPress === 'function',
      );
      const node = matches.find((item) => typeof item.type !== 'string') ?? matches[0];
      await act(async () => {
        node.props.onPress();
      });
    }
    expect(presses).toEqual(['取消', '放弃', '存草稿退出', '保存']);

    // 前三个按钮有底部分隔线，最后一个没有；堆叠后不再使用右边框。
    for (let index = 0; index < 3; index += 1) {
      const style = buttonStyle(`btn-${index}`);
      expect(style.borderBottomWidth).toBeGreaterThan(0);
      expect(style.borderRightWidth).toBeUndefined();
    }
    expect(buttonStyle('btn-3').borderBottomWidth).toBeUndefined();
  });

  it.each([2, 3])('%i 个按钮维持原有的横向单行布局', async (count) => {
    const buttons: DialogButton[] = Array.from({ length: count }, (_, index) => ({
      text: `按钮${index}`,
      testID: `row-btn-${index}`,
      onPress: jest.fn(),
    }));
    await renderDialog(buttons);

    expect(containerStyle().flexDirection).toBe('row');
    for (let index = 0; index < count; index += 1) {
      const style = buttonStyle(`row-btn-${index}`);
      if (index < count - 1) {
        expect(style.borderRightWidth).toBeGreaterThan(0);
      } else {
        expect(style.borderRightWidth).toBeUndefined();
      }
      expect(style.borderBottomWidth).toBeUndefined();
    }
  });
});
