import React from 'react';
import { View } from 'react-native';
import { Text } from './FontText';
import { fontFamilies, fontSizes, lineHeights, spacing } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface Props {
  content: string;
}

const SHORT_PARAGRAPH_THRESHOLD = 25;

const splitIntoParagraphs = (text: string): string[] => {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
};

const isShortParagraph = (text: string): boolean => {
  if (text.length <= SHORT_PARAGRAPH_THRESHOLD) return true;
  if (text.length <= 40 && !text.includes('，') && !text.includes('。')) return true;
  return false;
};

export const DiaryContent: React.FC<Props> = ({ content }) => {
  const styles = useStyles();
  if (!content.trim()) return null;

  const paragraphs = splitIntoParagraphs(content);

  return (
    <View style={styles.container}>
      {paragraphs.map((para, index) => {
        const isShort = isShortParagraph(para);
        return (
          <Text key={index} style={[styles.paragraph, isShort && styles.shortParagraph]}>
            {isShort ? para : '\u3000\u3000' + para.replace(/\n/g, '\n\u3000\u3000')}
          </Text>
        );
      })}
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    width: '100%',
  },
  paragraph: {
    fontSize: fontSizes[17],
    color: colors.text,
    lineHeight: lineHeights[34],
    fontFamily: fontFamilies.body,
    letterSpacing: 0.3,
    marginBottom: spacing[16],
    textAlign: 'justify',
  },
  shortParagraph: {
    textAlign: 'center',
    color: colors.textWarm,
    fontSize: fontSizes[16],
    lineHeight: lineHeights[32],
    marginBottom: spacing[20],
    marginTop: spacing[4],
  },
}));
