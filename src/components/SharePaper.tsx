import React, { useLayoutEffect } from 'react';
import { Image as Grain, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { fontFamilies, fontSizes, radius, spacing } from '../theme';
import { journal } from '../theme/journal';
import { PAPER, type PaperPage, type Photo } from '../utils/shareLayout';

const dateLabel = (timestamp: number) => {
  const d = new Date(timestamp);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getMonth() + 1)}.${two(d.getDate())}   星期${'日一二三四五六'[d.getDay()]}`;
};

// 与成图使用同一字体和可用宽度，让平台处理中文标点、表情和折行。
export function MeasureJournal({
  width,
  title,
  body,
  onLines,
}: {
  width: number;
  title: string;
  body: string;
  onLines: (key: 'title' | 'body', lines: string[]) => void;
}) {
  return (
    <View
      pointerEvents="none"
      style={s.measure}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {(['title', 'body'] as const).map((key) => {
        const text = key === 'title' ? title : body;
        return text ? (
          <Text
            key={key}
            testID={`measure-${key}`}
            allowFontScaling={false}
            style={[s[key], { width: width - 2 * PAPER.inset - 10 }]}
            onTextLayout={(e) => {
              const lines = e.nativeEvent.lines.map((line) => line.text.replace(/[\r\n]+$/, ''));
              // 原生返回不完整时不能把残缺的正文当作可导出的排版。
              onLines(key, lines.join('') === text.replace(/[\r\n]/g, '') ? lines : []);
            }}
          >
            {text}
          </Text>
        ) : null;
      })}
    </View>
  );
}

type ImageEvents = {
  onRatio: (id: string, ratio: number | null) => void;
  onDisplay: (id: string, ready: boolean) => void;
};

function Print({
  photo,
  single,
  tape,
  onRatio,
  onDisplay,
}: ImageEvents & {
  photo: Photo;
  single: boolean;
  tape: 'hero' | 'corner' | null;
}) {
  const { id, uri, ratio } = photo;
  // 重新分页或合并双列可能重新挂载图片，必须等新视图实际显示。
  useLayoutEffect(() => () => onDisplay(id, false), [id, onDisplay]);
  return (
    <View style={[s.print, { flexGrow: single ? 1 : ratio }]}>
      <Image
        style={{ height: '100%', aspectRatio: ratio, maxWidth: '100%' }}
        source={{ uri }}
        contentFit="contain"
        transition={0}
        onLoad={({ source }) => {
          const value = source.width / source.height;
          onRatio(id, Number.isFinite(value) && value > 0 ? Math.max(0.75, value) : 4 / 3);
        }}
        onDisplay={() => onDisplay(id, true)}
        onError={() => onRatio(id, null)}
      />
      {tape && <View style={[s.tape, tape === 'hero' ? s.hero : s.corner]} />}
    </View>
  );
}

export function SharePaper({
  page,
  index,
  total,
  width,
  date,
  cardRef,
  onDisplay,
  onRatio,
}: ImageEvents & {
  page: PaperPage;
  index: number;
  total: number;
  width: number;
  date: number;
  cardRef: React.Ref<View>;
}) {
  return (
    <View
      ref={cardRef}
      collapsable={false}
      testID={index === 0 ? 'share-image-card' : `share-image-card-${index + 1}`}
      style={[s.paper, { width }]}
    >
      {/* 共享小纹理，避免 Android 的 repeat 为每一页另建整页位图。 */}
      <View pointerEvents="none" style={[s.texture, { width, height: page.height }]}>
        {Array.from({ length: Math.ceil(page.height / width) }, (_, i) => (
          <Grain
            key={i}
            source={require('../../assets/share-paper-grain.png')}
            resizeMode="stretch"
            style={[s.grain, { width, height: width }]}
          />
        ))}
      </View>
      <View style={s.heading}>
        <Text allowFontScaling={false} style={s.date}>
          {dateLabel(date)}
        </Text>
        <View style={s.underline} />
      </View>
      {page.rows.map((row, i) => {
        const box = { height: row.height, marginTop: row.gap };
        if (row.type === 'photos')
          return (
            <View key={`album-${row.photos[0].id}`} style={[s.album, box]}>
              {row.photos.map((photo, j) => (
                <Print
                  key={photo.id}
                  photo={photo}
                  single={row.photos.length === 1}
                  tape={j === 0 ? row.tape : null}
                  onRatio={onRatio}
                  onDisplay={onDisplay}
                />
              ))}
            </View>
          );
        return (
          <View key={`line-${i}`} style={[s.line, box]}>
            {row.type === 'body' && !!row.text.trim() && <View style={s.rule} />}
            <Text
              allowFontScaling={false}
              adjustsFontSizeToFit
              numberOfLines={1}
              style={s[row.type]}
            >
              {row.text}
            </Text>
          </View>
        );
      })}
      <View style={s.footer}>
        <Text style={s.brand} allowFontScaling={false}>
          Vivido
        </Text>
        {total > 1 && (
          <Text style={s.page} allowFontScaling={false}>
            {index + 1} / {total}
          </Text>
        )}
      </View>
    </View>
  );
}

// 导出使用固定纸张和墨色，避免夜间模式改变分享给他人的图片。
const ink = journal.ink;
const s = StyleSheet.create({
  measure: { position: 'absolute', opacity: 0, top: 0, left: 0 },
  paper: { backgroundColor: journal.paper, paddingHorizontal: PAPER.inset },
  texture: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  grain: { opacity: 0.047 },
  heading: {
    height: PAPER.header,
    alignSelf: 'flex-start',
    paddingTop: spacing[24],
    marginLeft: spacing[5],
  },
  date: { fontFamily: fontFamilies.body, color: ink, fontSize: fontSizes[16], letterSpacing: 1 },
  underline: {
    marginTop: spacing[4],
    backgroundColor: journal.underline,
    height: 2,
    borderRadius: radius[2],
    transform: [{ rotate: '-1.5deg' }],
  },
  line: { paddingHorizontal: spacing[5], justifyContent: 'center' },
  title: {
    fontFamily: journal.serif,
    fontSize: fontSizes[28],
    lineHeight: PAPER.title,
    includeFontPadding: false,
    color: ink,
    letterSpacing: 0.9,
  },
  body: {
    fontFamily: journal.serif,
    fontSize: fontSizes[16],
    lineHeight: PAPER.body,
    includeFontPadding: false,
    color: ink,
    letterSpacing: 0.35,
  },
  rule: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 0.6,
    backgroundColor: journal.rule,
  },
  album: { flexDirection: 'row', gap: PAPER.gap },
  print: {
    flexBasis: 0,
    alignItems: 'center',
    padding: PAPER.frame,
    backgroundColor: journal.frame,
    boxShadow: journal.shadow,
  },
  tape: { position: 'absolute', backgroundColor: journal.tape },
  hero: { top: -10, width: 84, height: 21, alignSelf: 'center', transform: [{ rotate: '-3deg' }] },
  corner: { top: -5, left: 10, width: 46, height: 13, transform: [{ rotate: '-13deg' }] },
  footer: { height: PAPER.footer, justifyContent: 'center', alignItems: 'center' },
  brand: {
    fontFamily: fontFamilies.appName,
    fontSize: fontSizes[12],
    letterSpacing: 5,
    color: ink,
  },
  page: {
    position: 'absolute',
    right: 0,
    fontFamily: fontFamilies.body,
    fontSize: fontSizes[12],
    color: journal.muted,
  },
});
