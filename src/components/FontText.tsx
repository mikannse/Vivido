import React, { useContext } from 'react';
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextProps,
  type TextInputProps,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { BodyFontContext } from '../contexts/BodyFontContext';
import { fontFamilies } from '../theme';

function useBodyStyle(style: StyleProp<TextStyle>) {
  const family = useContext(BodyFontContext);
  if (family === fontFamilies.body || StyleSheet.flatten(style)?.fontFamily !== fontFamilies.body) {
    return style;
  }
  return [style, { fontFamily: family }];
}

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={useBodyStyle(style)} />;
}

export const TextInput = React.forwardRef<NativeTextInput, TextInputProps>(function TextInput(
  { style, ...props },
  ref,
) {
  return <NativeTextInput {...props} ref={ref} style={useBodyStyle(style)} />;
});
