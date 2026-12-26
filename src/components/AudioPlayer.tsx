import React, { useEffect } from 'react';
import { View, TouchableOpacity } from 'react-native';
import { Text } from './FontText';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { typography, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles } from '../theme/ThemeContext';

interface AudioPlayerProps {
  uri: string;
  /** 可选的删除入口（详情/编辑场景） */
  onDelete?: () => void;
  compact?: boolean;
  /** 播放器中间的说明文字，默认“音频”；导入文件时传文件名 */
  label?: string;
}

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

/**
 * 语音附件播放器（Story 4.2）。
 * 用 useAudioPlayer 播放，显示播放/暂停与进度；
 * 组件卸载时自动释放（E9）。同一时刻由 React key/挂载数量保证只播一条。
 */
export const AudioPlayer: React.FC<AudioPlayerProps> = ({ uri, onDelete, compact, label }) => {
  const styles = useStyles();
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  // 卸载即释放，避免后台泄漏（E9）
  useEffect(() => {
    return () => {
      try {
        player.remove();
      } catch {
        // ignore release errors
      }
    };
  }, [player]);

  const isPlaying = status.playing;
  const duration = status.duration ?? 0;
  const currentTime = status.currentTime ?? 0;
  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

  const togglePlay = () => {
    if (isPlaying) {
      player.pause();
    } else {
      // 播放结束后再次点击从头播放
      if (status.didJustFinish || currentTime >= duration) {
        player.seekTo(0);
      }
      player.play();
    }
  };

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <TouchableOpacity style={styles.playButton} onPress={togglePlay} activeOpacity={0.8}>
        <Text style={styles.playIcon}>{isPlaying ? '❚❚' : '▶'}</Text>
      </TouchableOpacity>

      <View style={styles.body}>
        <View style={styles.track}>
          <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
        </View>
        <View style={styles.meta}>
          <Text style={styles.time}>{formatTime(currentTime)}</Text>
          <Text style={styles.label} numberOfLines={1}>
            {label || '音频'}
          </Text>
          <Text style={styles.time}>{formatTime(duration)}</Text>
        </View>
      </View>

      {onDelete && (
        <TouchableOpacity style={styles.deleteButton} onPress={onDelete} activeOpacity={0.8}>
          <Text style={styles.deleteText}>✕</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius[14],
    padding: spacing[12],
    gap: spacing[12],
    borderWidth: 1,
    borderColor: alpha(colors.borderWarm, 0.4),
  },
  containerCompact: {
    padding: spacing[8],
  },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: radius[22],
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIcon: {
    fontSize: fontSizes[15],
    color: colors.onPrimary,
    marginLeft: spacing[1],
  },
  body: {
    flex: 1,
  },
  track: {
    height: 4,
    borderRadius: radius[2],
    backgroundColor: colors.border,
    overflow: 'hidden',
    marginBottom: spacing[6],
  },
  trackFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  meta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  time: {
    ...typography.body,
    fontSize: fontSizes[11],
    color: colors.textTertiary,
  },
  label: {
    ...typography.body,
    flex: 1,
    fontSize: fontSizes[11],
    color: colors.textSecondary,
    textAlign: 'center',
    marginHorizontal: spacing[8],
  },
  deleteButton: {
    width: 28,
    height: 28,
    borderRadius: radius[14],
    backgroundColor: alpha(colors.text, 0.08),
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteText: {
    fontSize: fontSizes[12],
    color: colors.textSecondary,
    fontWeight: '600',
  },
}));
