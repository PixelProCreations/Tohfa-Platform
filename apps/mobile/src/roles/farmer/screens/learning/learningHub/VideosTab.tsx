import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { EmptyState } from '@tohfa/mobile-ui';
import { colors, authPalette as P } from '../../../theme';
import { ICON } from './constants';
import { type VideoItem } from './data';
import { lh } from './i18n';
import { PlayCircleMiniIcon, PlayTriangleOutlineIcon, VerifiedBadgeIcon } from './icons';
import { styles } from './styles';

interface Props {
  featuredVideo: VideoItem | null;
  videos: VideoItem[];
  isFeaturedMatch: boolean;
  onOpenVideo: (video: VideoItem) => void;
}

export function VideosTab({ featuredVideo, videos, isFeaturedMatch, onOpenVideo }: Props): React.JSX.Element {
  return (
    <View>
      {isFeaturedMatch && featuredVideo && (
        <TouchableOpacity
          style={styles.featuredCard}
          activeOpacity={0.92}
          onPress={() => onOpenVideo(featuredVideo)}
          accessibilityRole="button"
          accessibilityLabel={lh('video.featuredA11y', { title: featuredVideo.title })}
        >
          <View style={[styles.featuredThumbnail, { backgroundColor: featuredVideo.bgColor }]}>
            <View style={styles.featuredBadge}>
              <Text style={styles.featuredBadgeText}>{lh('video.featured')}</Text>
            </View>
            <View style={styles.featuredPlayCircle}>
              <PlayTriangleOutlineIcon size={ICON.featuredPlay} color={P.greenDeep1} />
            </View>
            <View style={styles.featuredDurationBadge}>
              <Text style={styles.durationBadgeText}>{featuredVideo.duration}</Text>
            </View>
          </View>

          <View style={styles.featuredInfo}>
            <Text style={styles.featuredTitle}>{featuredVideo.title}</Text>
            <View style={styles.authorRow}>
              <VerifiedBadgeIcon size={ICON.verified} color={colors.brandGreen} />
              <Text style={styles.authorText}>
                {featuredVideo.author} · {featuredVideo.date}
              </Text>
            </View>
          </View>
        </TouchableOpacity>
      )}

      <Text style={styles.sectionHeaderTitle}>{lh('video.latest')}</Text>

      {videos.map((video) => (
        <TouchableOpacity
          key={video.id}
          style={styles.videoCard}
          activeOpacity={0.88}
          onPress={() => onOpenVideo(video)}
          accessibilityRole="button"
          accessibilityLabel={lh('video.playA11y', { title: video.title })}
        >
          <View style={[styles.videoThumbnail, { backgroundColor: video.bgColor }]}>
            <PlayCircleMiniIcon size={ICON.videoPlay} color={P.weatherCloudWhite} />
            <View style={styles.videoDurationBadge}>
              <Text style={styles.videoDurationText}>{video.duration}</Text>
            </View>
          </View>

          <View style={styles.videoDetails}>
            <Text style={styles.videoTitle} numberOfLines={2}>
              {video.title}
            </Text>
            <Text style={styles.videoSubtitle}>
              {video.author} · {video.date}
            </Text>
          </View>
        </TouchableOpacity>
      ))}

      {videos.length === 0 && !isFeaturedMatch && (
        <EmptyState
          variant="screen"
          iconName="search"
          title={lh('video.emptyTitle')}
          message={lh('video.emptyHint')}
        />
      )}
    </View>
  );
}
