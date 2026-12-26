import React, { useState, useCallback } from 'react';
import { View, TouchableOpacity, ScrollView } from 'react-native';
import { Text, TextInput } from './FontText';
import { useFocusEffect } from '@react-navigation/native';
import { Tag } from '../types';
import { getAllTags, createTag } from '../services/database';
import { fontFamilies, fontSizes, spacing, radius, alpha } from '../theme';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

interface TagEditorProps {
  selectedTags: Tag[];
  onTagsChange: (tags: Tag[]) => void;
}

export const TagEditor: React.FC<TagEditorProps> = ({ selectedTags, onTagsChange }) => {
  const styles = useStyles();
  const { colors, dark } = useTheme();
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [showInput, setShowInput] = useState(false);
  const [newTagName, setNewTagName] = useState('');

  // Reload tags when screen comes into focus (e.g., after returning from deleting a tag)
  useFocusEffect(
    useCallback(() => {
      loadAllTags();
    }, []),
  );

  const loadAllTags = async () => {
    try {
      const tags = await getAllTags();
      setAllTags(tags);
    } catch (error) {
      console.error('Failed to load tags:', error);
    }
  };

  const handleAddTag = async (tag: Tag) => {
    if (selectedTags.some((t) => t.id === tag.id)) {
      return; // Already selected
    }
    onTagsChange([...selectedTags, tag]);
  };

  const MAX_TAG_LENGTH = 20;

  const handleCreateTag = async () => {
    const name = newTagName.trim();
    if (!name) return;
    if (name.length > MAX_TAG_LENGTH) return;

    try {
      // Check if tag already exists
      const existing = allTags.find((t) => t.name === name);
      if (existing) {
        handleAddTag(existing);
      } else {
        const newTag = await createTag(name);
        setAllTags([...allTags, newTag]);
        handleAddTag(newTag);
      }
      setNewTagName('');
      setShowInput(false);
    } catch (error) {
      console.error('Failed to create tag:', error);
    }
  };

  const handleRemoveSelectedTag = (tagId: string) => {
    const newSelectedTags = selectedTags.filter((t) => t.id !== tagId);
    onTagsChange(newSelectedTags);
  };

  const unselectedTags = allTags.filter((tag) => !selectedTags.some((t) => t.id === tag.id));

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.label}>标签</Text>
        <TouchableOpacity onPress={() => setShowInput(!showInput)}>
          <Text style={styles.addButton}>{showInput ? '取消' : '+ 添加'}</Text>
        </TouchableOpacity>
      </View>

      {showInput && (
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={newTagName}
            onChangeText={setNewTagName}
            placeholder="输入标签名称"
            placeholderTextColor={colors.textTertiary}
            autoFocus
            multiline={false}
            numberOfLines={1}
            scrollEnabled={false}
            onSubmitEditing={handleCreateTag}
          />
          <TouchableOpacity
            style={styles.createButton}
            onPress={handleCreateTag}
            disabled={!newTagName.trim()}
          >
            <Text style={styles.createButtonText}>创建</Text>
          </TouchableOpacity>
        </View>
      )}

      {selectedTags.length > 0 && (
        <View style={styles.tagsContainer}>
          {selectedTags.map((tag) => (
            <TouchableOpacity
              key={tag.id}
              style={[styles.tag, { backgroundColor: tag.color + '20', borderColor: tag.color }]}
              onPress={() => handleRemoveSelectedTag(tag.id)}
            >
              <Text style={[styles.tagText, { color: dark ? colors.text : tag.color }]}>
                {tag.name}
              </Text>
              <Text style={[styles.removeIcon, { color: dark ? colors.text : tag.color }]}>×</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {unselectedTags.length > 0 && (
        <View style={styles.availableContainer}>
          <Text style={styles.availableLabel}>可选标签：</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {unselectedTags.map((tag) => (
              <TouchableOpacity
                key={tag.id}
                style={[styles.availableTag, { borderColor: tag.color }]}
                onPress={() => handleAddTag(tag)}
              >
                <Text style={[styles.availableTagText, { color: dark ? colors.text : tag.color }]}>
                  + {tag.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const useStyles = createThemedStyles(({ colors }) => ({
  container: {
    paddingHorizontal: spacing[16],
    paddingTop: spacing[20],
    backgroundColor: colors.paper,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing[12],
  },
  label: {
    fontSize: fontSizes[14],
    fontWeight: '600',
    color: colors.textWarm,
    fontFamily: fontFamilies.body,
  },
  addButton: {
    fontSize: fontSizes[14],
    color: colors.primary,
    fontWeight: '500',
    fontFamily: fontFamilies.body,
  },
  inputRow: {
    flexDirection: 'row',
    marginBottom: spacing[12],
    gap: spacing[8],
  },
  input: {
    flex: 1,
    backgroundColor: alpha(colors.surface, 0.6),
    borderRadius: radius[8],
    paddingHorizontal: spacing[12],
    paddingVertical: 0,
    height: 40,
    fontSize: fontSizes[14],
    color: colors.text,
    borderWidth: 1,
    borderColor: alpha(colors.primary, 0.15),
    fontFamily: fontFamilies.body,
  },
  createButton: {
    backgroundColor: colors.primary,
    borderRadius: radius[8],
    paddingHorizontal: spacing[16],
    justifyContent: 'center',
  },
  createButtonText: {
    color: colors.onPrimary,
    fontSize: fontSizes[14],
    fontWeight: '500',
    fontFamily: fontFamilies.body,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[8],
    marginBottom: spacing[12],
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing[12],
    paddingVertical: spacing[6],
    borderRadius: radius[16],
    borderWidth: 1,
  },
  tagText: {
    fontSize: fontSizes[13],
    fontWeight: '500',
  },
  removeIcon: {
    marginLeft: spacing[4],
    fontSize: fontSizes[16],
    fontWeight: '600',
  },
  availableContainer: {
    marginTop: spacing[4],
  },
  availableLabel: {
    fontSize: fontSizes[12],
    color: colors.textMuted,
    marginBottom: spacing[8],
    fontFamily: fontFamilies.body,
  },
  availableTag: {
    paddingHorizontal: spacing[12],
    paddingVertical: spacing[6],
    borderRadius: radius[16],
    borderWidth: 1,
    borderStyle: 'dashed',
    marginRight: spacing[8],
  },
  availableTagText: {
    fontSize: fontSizes[13],
  },
}));
