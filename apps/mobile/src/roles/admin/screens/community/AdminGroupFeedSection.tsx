import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AdminConfirmDialog } from '../../components';
import {
  createAdminGroupPost,
  createAdminGroupPostComment,
  deleteAdminGroupPost,
  listAdminGroupPostComments,
  listAdminGroupPosts,
  type AdminGroupPostCommentDto,
  type AdminGroupPostDto,
} from '../../api/learning';
import { adminErrorKey } from '../../api/errors';
import { t } from '../../i18n';
import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  isAdminGroupImageMimeType,
  pickAdminGroupPostMedia,
  uploadAdminGroupPostMedia,
  type PickedAdminGroupMedia,
} from './adminGroupMedia';

const GROUP_MESSAGE_MAX_LENGTH = 4000;

function PaperclipIcon({ size = 16, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CommentBubbleIcon({ size = 14, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function DocumentIcon({ size = 16, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function authorInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? 'M';
  const second = parts[1]?.[0] ?? '';
  return `${first}${second}`.toUpperCase();
}

function formatPostDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function commentsLabel(count: number): string {
  if (count === 0) return t('community.groupFeed.commentsZero');
  if (count === 1) return t('community.groupFeed.commentsOne');
  return t('community.groupFeed.commentsMany', { count: String(count) });
}

export interface AdminGroupFeedSectionProps {
  groupId: string;
  allowed: boolean;
}

export function AdminGroupFeedSection({ groupId, allowed }: AdminGroupFeedSectionProps) {
  const [posts, setPosts] = useState<AdminGroupPostDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [postDraft, setPostDraft] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PickedAdminGroupMedia | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [posting, setPosting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, AdminGroupPostCommentDto[]>>({});
  const [commentsLoadingByPost, setCommentsLoadingByPost] = useState<Record<string, boolean>>({});
  const [commentDraftByPost, setCommentDraftByPost] = useState<Record<string, string>>({});
  const [commentSubmittingByPost, setCommentSubmittingByPost] = useState<Record<string, boolean>>({});

  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);

  const loadFeed = useCallback(async (signal?: AbortSignal) => {
    if (!allowed) return;
    setLoading(true);
    setLoadError(null);
    try {
      const page = await listAdminGroupPosts(groupId, { page: 1, limit: 50 }, signal);
      if (signal?.aborted) return;
      setPosts(page.items);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [allowed, groupId]);

  useEffect(() => {
    const ac = new AbortController();
    void loadFeed(ac.signal);
    return () => ac.abort();
  }, [loadFeed]);

  const handleAttachMedia = useCallback(async () => {
    setActionError(null);
    const outcome = await pickAdminGroupPostMedia();
    if (outcome.kind === 'picked') {
      setPendingMedia(outcome.file);
    } else if (outcome.kind === 'tooLarge') {
      setActionError('Selected file exceeds 10 MB limit.');
    } else if (outcome.kind === 'failed') {
      setActionError(t('community.groupFeed.errorGeneric'));
    }
  }, []);

  const handleCreatePost = useCallback(async () => {
    const trimmed = postDraft.trim();
    if ((!trimmed && !pendingMedia) || posting) return;

    setPosting(true);
    setActionError(null);
    try {
      let mediaUploadId: string | undefined;
      if (pendingMedia) {
        setUploadProgress(0);
        mediaUploadId = await uploadAdminGroupPostMedia(pendingMedia, (pct) => {
          setUploadProgress(pct);
        });
      }
      const created = await createAdminGroupPost(groupId, {
        ...(trimmed ? { body: trimmed } : {}),
        ...(mediaUploadId ? { mediaUploadId } : {}),
      });
      setPosts((prev) => [created, ...prev]);
      setPostDraft('');
      setPendingMedia(null);
    } catch (err) {
      setActionError(t(adminErrorKey(err)) || t('community.groupFeed.errorGeneric'));
    } finally {
      setPosting(false);
      setUploadProgress(null);
    }
  }, [groupId, pendingMedia, postDraft, posting]);

  const handleDeletePost = useCallback((postId: string) => {
    setConfirmDeletePostId(postId);
  }, []);

  const confirmDeletePost = useCallback(() => {
    if (confirmDeletePostId === null) return;
    const postId = confirmDeletePostId;
    setConfirmDeletePostId(null);
    void deleteAdminGroupPost(groupId, postId)
      .then(() => {
        setPosts((prev) => prev.filter((p) => p.id !== postId));
      })
      .catch((err) => {
        setActionError(t(adminErrorKey(err)) || t('community.groupFeed.errorGeneric'));
      });
  }, [confirmDeletePostId, groupId]);

  const handleToggleComments = useCallback(
    async (postId: string) => {
      const nextExpanded = !expandedPostIds[postId];
      setExpandedPostIds((prev) => ({ ...prev, [postId]: nextExpanded }));
      if (!nextExpanded || commentsByPost[postId] !== undefined) return;

      setCommentsLoadingByPost((prev) => ({ ...prev, [postId]: true }));
      try {
        const res = await listAdminGroupPostComments(groupId, postId);
        setCommentsByPost((prev) => ({ ...prev, [postId]: res.items }));
      } catch (err) {
        setActionError(t(adminErrorKey(err)) || t('community.groupFeed.errorGeneric'));
      } finally {
        setCommentsLoadingByPost((prev) => ({ ...prev, [postId]: false }));
      }
    },
    [commentsByPost, expandedPostIds, groupId],
  );

  const handleSendReply = useCallback(
    async (postId: string) => {
      const text = (commentDraftByPost[postId] ?? '').trim();
      if (!text || commentSubmittingByPost[postId]) return;

      setCommentSubmittingByPost((prev) => ({ ...prev, [postId]: true }));
      setActionError(null);
      try {
        const created = await createAdminGroupPostComment(groupId, postId, text);
        setCommentsByPost((prev) => ({
          ...prev,
          [postId]: [...(prev[postId] ?? []), created],
        }));
        setPosts((prev) =>
          prev.map((p) => (p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p)),
        );
        setCommentDraftByPost((prev) => ({ ...prev, [postId]: '' }));
      } catch (err) {
        setActionError(t(adminErrorKey(err)) || t('community.groupFeed.errorGeneric'));
      } finally {
        setCommentSubmittingByPost((prev) => ({ ...prev, [postId]: false }));
      }
    },
    [commentDraftByPost, commentSubmittingByPost, groupId],
  );

  const openMediaAttachment = useCallback((url: string, mimeType: string) => {
    if (isAdminGroupImageMimeType(mimeType)) {
      setPreviewImageUrl(url);
    } else {
      void Linking.openURL(url);
    }
  }, []);

  if (!allowed) return null;

  const canSubmit = (postDraft.trim().length > 0 || pendingMedia !== null) && !posting;

  return (
    <View style={styles.container} testID="community.groupFeed.section">
      <Text style={styles.sectionHeading}>{t('community.groupFeed.sectionTitle')}</Text>

      {/* Admin Composer */}
      <View style={styles.composerCard}>
        <TextInput
          style={styles.composerInput}
          placeholder={t('community.groupFeed.composerPlaceholder')}
          placeholderTextColor={adminColors.placeholder}
          multiline
          maxLength={GROUP_MESSAGE_MAX_LENGTH}
          value={postDraft}
          onChangeText={setPostDraft}
          editable={!posting}
          testID="community.groupFeed.composerInput"
        />

        {pendingMedia !== null ? (
          <View style={styles.pendingMediaChip}>
            <Text style={styles.pendingMediaName} numberOfLines={1}>
              {pendingMedia.name}
            </Text>
            <TouchableOpacity
              onPress={() => setPendingMedia(null)}
              disabled={posting}
              accessibilityRole="button"
              testID="community.groupFeed.removeMedia"
            >
              <Text style={styles.removeMediaText}>{t('community.groupFeed.removeMedia')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {uploadProgress !== null ? (
          <Text style={styles.progressText}>
            {t('community.groupFeed.uploading', { pct: String(uploadProgress) })}
          </Text>
        ) : null}

        {actionError !== null ? (
          <Text style={styles.errorText} testID="community.groupFeed.actionError">
            {actionError}
          </Text>
        ) : null}

        <View style={styles.composerActionsRow}>
          <TouchableOpacity
            style={styles.attachBtn}
            onPress={() => void handleAttachMedia()}
            disabled={posting}
            activeOpacity={0.8}
            accessibilityRole="button"
            testID="community.groupFeed.attachMedia"
          >
            <PaperclipIcon size={15} color={adminColors.brandDeep} />
            <Text style={styles.attachBtnText}>{t('community.groupFeed.attachMedia')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.postBtn, !canSubmit && styles.postBtnDisabled]}
            onPress={() => void handleCreatePost()}
            disabled={!canSubmit}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit, busy: posting }}
            testID="community.groupFeed.sendPost"
          >
            <Text style={styles.postBtnText}>
              {posting ? t('community.groupFeed.sending') : t('community.groupFeed.sendPost')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Feed List */}
      {loading && posts.length === 0 ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="small" color={adminColors.brand} />
          <Text style={styles.stateText}>{t('community.groupFeed.loading')}</Text>
        </View>
      ) : loadError !== null && posts.length === 0 ? (
        <View style={styles.stateBox}>
          <Text style={styles.errorText}>{t(adminErrorKey(loadError))}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => void loadFeed()}
            accessibilityRole="button"
            testID="community.groupFeed.retry"
          >
            <Text style={styles.retryBtnText}>{t('community.groupFeed.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : posts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.stateText}>{t('community.groupFeed.empty')}</Text>
        </View>
      ) : (
        <View style={styles.feedList}>
          {posts.map((post) => {
            const commentsExpanded = Boolean(expandedPostIds[post.id]);
            const comments = commentsByPost[post.id] ?? [];
            const commentsLoading = Boolean(commentsLoadingByPost[post.id]);
            const commentDraft = commentDraftByPost[post.id] ?? '';
            const commentSubmitting = Boolean(commentSubmittingByPost[post.id]);
            const isAdminAuthor = post.authorRole === 'ADMIN';

            return (
              <View key={post.id} style={styles.postCard} testID={`community.groupFeed.post.${post.id}`}>
                <View style={styles.postHeader}>
                  <View
                    style={[
                      styles.avatarCircle,
                      { backgroundColor: isAdminAuthor ? adminColors.brand : adminColors.info.text },
                    ]}
                  >
                    <Text style={styles.avatarText}>{authorInitials(post.authorName)}</Text>
                  </View>

                  <View style={styles.postAuthorCol}>
                    <View style={styles.authorNameRow}>
                      <Text style={styles.authorName}>
                        {post.isSelf ? t('community.groupFeed.you') : post.authorName}
                      </Text>
                      <View
                        style={[
                          styles.roleBadge,
                          isAdminAuthor ? styles.roleBadgeAdmin : styles.roleBadgeFarmer,
                        ]}
                      >
                        <Text
                          style={[
                            styles.roleBadgeText,
                            { color: isAdminAuthor ? adminColors.brandDeep : adminColors.info.text },
                          ]}
                        >
                          {isAdminAuthor
                            ? t('community.groupFeed.adminBadge')
                            : t('community.groupFeed.farmerBadge')}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.postTimestamp}>{formatPostDate(post.createdAt)}</Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => handleDeletePost(post.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t('community.groupFeed.deletePost')}
                    testID={`community.groupFeed.deletePost.${post.id}`}
                  >
                    <Text style={styles.deleteBtnText}>{t('community.groupFeed.deletePost')}</Text>
                  </TouchableOpacity>
                </View>

                {post.body.trim().length > 0 ? (
                  <Text style={styles.postBody}>{post.body}</Text>
                ) : null}

                {post.media !== null ? (
                  isAdminGroupImageMimeType(post.media.mimeType) ? (
                    <TouchableOpacity
                      onPress={() => openMediaAttachment(post.media!.url, post.media!.mimeType)}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                      testID={`community.groupFeed.postImage.${post.id}`}
                    >
                      <Image
                        source={{ uri: post.media.url }}
                        style={styles.postImage}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.postDocPill}
                      onPress={() => openMediaAttachment(post.media!.url, post.media!.mimeType)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      testID={`community.groupFeed.postDoc.${post.id}`}
                    >
                      <DocumentIcon size={16} color={adminColors.brandDeep} />
                      <Text style={styles.postDocText}>
                        {t('community.groupFeed.pdfAttachment')} · {t('community.groupFeed.openMedia')}
                      </Text>
                    </TouchableOpacity>
                  )
                ) : null}

                <TouchableOpacity
                  style={styles.commentsFooterBtn}
                  onPress={() => void handleToggleComments(post.id)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  testID={`community.groupFeed.toggleComments.${post.id}`}
                >
                  <CommentBubbleIcon size={14} color={adminColors.muted} />
                  <Text style={styles.commentsCountText}>{commentsLabel(post.commentsCount)}</Text>
                </TouchableOpacity>

                {commentsExpanded ? (
                  <View style={styles.commentsDrawer} testID={`community.groupFeed.comments.${post.id}`}>
                    {commentsLoading ? (
                      <ActivityIndicator size="small" color={adminColors.brand} />
                    ) : comments.length === 0 ? (
                      <Text style={styles.commentsEmptyText}>{t('community.groupFeed.commentsEmpty')}</Text>
                    ) : (
                      comments.map((c) => {
                        const cAdmin = c.authorRole === 'ADMIN';
                        return (
                          <View key={c.id} style={styles.commentRow}>
                            <Text style={styles.commentAuthor}>
                              {c.isSelf ? t('community.groupFeed.you') : c.authorName}
                              {cAdmin ? ` · ${t('community.groupFeed.adminBadge')}` : ''}
                            </Text>
                            <Text style={styles.commentBody}>{c.body}</Text>
                          </View>
                        );
                      })
                    )}

                    <View style={styles.replyComposerRow}>
                      <TextInput
                        style={styles.replyInput}
                        placeholder={t('community.groupFeed.replyPlaceholder')}
                        placeholderTextColor={adminColors.placeholder}
                        value={commentDraft}
                        onChangeText={(val) =>
                          setCommentDraftByPost((prev) => ({ ...prev, [post.id]: val }))
                        }
                        maxLength={GROUP_MESSAGE_MAX_LENGTH}
                        testID={`community.groupFeed.replyInput.${post.id}`}
                      />
                      <TouchableOpacity
                        style={[
                          styles.replySendBtn,
                          (!commentDraft.trim() || commentSubmitting) && styles.postBtnDisabled,
                        ]}
                        onPress={() => void handleSendReply(post.id)}
                        disabled={!commentDraft.trim() || commentSubmitting}
                        accessibilityRole="button"
                        testID={`community.groupFeed.sendReply.${post.id}`}
                      >
                        <Text style={styles.replySendText}>{t('community.groupFeed.sendReply')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {/* Fullscreen Image Preview */}
      <Modal
        visible={previewImageUrl !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setPreviewImageUrl(null)}
        >
          {previewImageUrl !== null ? (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.modalImage}
              resizeMode="contain"
            />
          ) : null}
        </TouchableOpacity>
      </Modal>

      <AdminConfirmDialog
        visible={confirmDeletePostId !== null}
        title={t('community.groupFeed.deleteConfirmTitle')}
        message={t('community.groupFeed.deleteConfirmBody')}
        confirmLabel={t('community.groupFeed.deletePost')}
        cancelLabel={t('community.action.cancel')}
        destructive
        variant="danger"
        onConfirm={confirmDeletePost}
        onCancel={() => setConfirmDeletePostId(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 4,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 18,
    marginBottom: 10,
  },
  composerCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 12,
    gap: 10,
    ...adminShadow.sm,
  },
  composerInput: {
    ...adminType.body,
    color: adminColors.ink,
    minHeight: 54,
    textAlignVertical: 'top',
    padding: 0,
  },
  pendingMediaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  pendingMediaName: {
    ...adminType.rowMeta,
    color: adminColors.brandDeep,
    fontWeight: '700',
    flex: 1,
  },
  removeMediaText: {
    ...adminType.caption,
    color: adminColors.danger.text,
  },
  progressText: {
    ...adminType.rowMeta,
    color: adminColors.brandDeep,
  },
  errorText: {
    ...adminType.rowMeta,
    color: adminColors.danger.text,
  },
  composerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingTop: 10,
    gap: 8,
  },
  attachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
  },
  attachBtnText: {
    ...adminType.caption,
    color: adminColors.brandDeep,
    fontSize: 11.5,
  },
  postBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  postBtnDisabled: {
    opacity: 0.45,
  },
  postBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
    fontSize: 12.5,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    gap: 8,
  },
  stateText: {
    ...adminType.body,
    color: adminColors.muted,
    textAlign: 'center',
  },
  emptyCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 16,
    marginTop: 10,
  },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.brand,
  },
  retryBtnText: {
    ...adminType.caption,
    color: adminColors.brandDeep,
  },
  feedList: {
    marginTop: 12,
    gap: 10,
  },
  postCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 14,
    gap: 10,
    ...adminShadow.sm,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontSize: 12,
  },
  postAuthorCol: {
    flex: 1,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  authorName: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontSize: 13,
  },
  roleBadge: {
    borderRadius: adminRadius.xs,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  roleBadgeAdmin: {
    backgroundColor: adminColors.brandSoft.bg,
  },
  roleBadgeFarmer: {
    backgroundColor: adminColors.info.bg,
  },
  roleBadgeText: {
    ...adminType.caption,
    fontSize: 10,
  },
  postTimestamp: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 1,
  },
  deleteBtnText: {
    ...adminType.caption,
    color: adminColors.danger.text,
  },
  postBody: {
    ...adminType.body,
    color: adminColors.ink,
    lineHeight: 20,
  },
  postImage: {
    width: '100%',
    height: 180,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.canvas,
  },
  postDocPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
  },
  postDocText: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
    fontSize: 12,
  },
  commentsFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  commentsCountText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    fontWeight: '700',
  },
  commentsDrawer: {
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingTop: 10,
    gap: 8,
  },
  commentsEmptyText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  commentRow: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.xs,
    padding: 8,
    gap: 2,
  },
  commentAuthor: {
    ...adminType.caption,
    color: adminColors.ink,
    fontSize: 11,
  },
  commentBody: {
    ...adminType.body,
    color: adminColors.ink,
    fontSize: 12.5,
  },
  replyComposerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  replyInput: {
    ...adminType.body,
    flex: 1,
    fontSize: 12.5,
    color: adminColors.ink,
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  replySendBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  replySendText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontSize: 11.5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminColors.toast.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: adminSpacing.lg,
  },
  modalImage: {
    width: '100%',
    height: '80%',
  },
});
