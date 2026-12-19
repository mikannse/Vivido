import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
} from 'react-native';
import { colors, fontSizes, lineHeights, spacing, radius, shadows, alpha } from '../theme';

interface DialogButton {
  text: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
  testID?: string;
}

interface StyledDialogProps {
  visible: boolean;
  title: string;
  message: string;
  buttons: DialogButton[];
  onDismiss?: () => void;
}

const BRAND_GOLD = colors.primary;
const TEXT_PRIMARY = colors.text;
const TEXT_SECONDARY = colors.textSecondary;
const BG_CARD = colors.surface;
const BG_OVERLAY = alpha(colors.black, 0.5);

export const StyledDialog: React.FC<StyledDialogProps> = ({
  visible,
  title,
  message,
  buttons,
  onDismiss,
}) => {
  // 4+ 个按钮（如未保存弹窗：取消/放弃/存草稿退出/保存）横向排不下，
  // 改为纵向堆叠保证文案可读；≤3 个按钮保持原有横排布局。
  const stacked = buttons.length > 3;

  const getButtonStyle = (style?: 'default' | 'cancel' | 'destructive') => {
    switch (style) {
      case 'cancel':
        return styles.buttonCancel;
      case 'destructive':
        return styles.buttonDestructive;
      default:
        return styles.buttonDefault;
    }
  };

  const getTextStyle = (style?: 'default' | 'cancel' | 'destructive') => {
    switch (style) {
      case 'cancel':
        return styles.textCancel;
      case 'destructive':
        return styles.textDestructive;
      default:
        return styles.textDefault;
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <TouchableWithoutFeedback onPress={onDismiss}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.dialog}>
              <View style={styles.content}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.message}>{message}</Text>
              </View>
              <View
                testID="styled-dialog-buttons"
                style={[styles.buttonContainer, stacked && styles.buttonContainerStacked]}
              >
                {buttons.map((button, index) => (
                  <TouchableOpacity
                    key={index}
                    testID={button.testID}
                    style={[
                      styles.button,
                      stacked && styles.buttonStacked,
                      getButtonStyle(button.style),
                      index < buttons.length - 1 &&
                        (stacked ? styles.buttonStackBorder : styles.buttonBorder),
                    ]}
                    onPress={button.onPress}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.buttonText, getTextStyle(button.style)]}>
                      {button.text}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

// Alert dialog helper - mimics Alert.alert API but uses styled dialog
export const showAlert = (
  title: string,
  message: string,
  buttons?: {
    text?: string;
    onPress?: () => void;
    style?: 'default' | 'cancel' | 'destructive';
  }[],
): void => {
  // This is a simple wrapper - actual implementation uses the modal state in components
  // Components should use StyledDialog directly with proper state management
  console.warn('showAlert is deprecated. Use StyledDialog component directly.');
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: BG_OVERLAY,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialog: {
    width: 280,
    backgroundColor: BG_CARD,
    borderRadius: radius[16],
    overflow: 'hidden',
    ...shadows.dialog,
  },
  content: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[24],
    paddingBottom: spacing[16],
  },
  title: {
    fontSize: fontSizes[18],
    fontWeight: '600',
    color: TEXT_PRIMARY,
    textAlign: 'center',
    marginBottom: spacing[8],
  },
  message: {
    fontSize: fontSizes[14],
    color: TEXT_SECONDARY,
    textAlign: 'center',
    lineHeight: lineHeights[20],
  },
  buttonContainer: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  buttonContainerStacked: {
    flexDirection: 'column',
  },
  button: {
    flex: 1,
    paddingVertical: spacing[14],
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonStacked: {
    flex: 0,
    paddingVertical: spacing[15],
  },
  buttonBorder: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  buttonStackBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  buttonDefault: {},
  buttonCancel: {},
  buttonDestructive: {},
  buttonText: {
    fontSize: fontSizes[16],
    fontWeight: '500',
  },
  textDefault: {
    color: BRAND_GOLD,
  },
  textCancel: {
    color: TEXT_SECONDARY,
  },
  textDestructive: {
    color: colors.danger,
  },
});
