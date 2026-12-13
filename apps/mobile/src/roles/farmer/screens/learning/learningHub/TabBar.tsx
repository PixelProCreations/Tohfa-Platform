import React, { useEffect, useRef } from 'react';
import { ScrollView, type ScrollViewInstance, Text, TouchableOpacity, View } from 'react-native';
import { TABS, TAB_LABEL_KEY } from './constants';
import type { TabType } from './data';
import { lh } from './i18n';
import { styles } from './styles';

interface Props {
  activeTab: TabType;
  onChange: (tab: TabType) => void;
}

export function TabBar({ activeTab, onChange }: Props): React.JSX.Element {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const tabX = useRef<Record<string, number>>({});

  // Five tabs can be wider than the screen (Tamil labels especially): the row scrolls, and the
  // active tab is brought into view so coming back from a group never leaves it off-screen.
  useEffect(() => {
    const x = tabX.current[activeTab];
    if (x !== undefined) scrollRef.current?.scrollTo({ x: Math.max(0, x - 24), animated: true });
  }, [activeTab]);

  return (
    <View style={styles.tabBar}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabBarRow}
      >
      {TABS.map((tab) => {
        const isActive = activeTab === tab;
        return (
          <TouchableOpacity
            key={tab}
            style={[styles.tabItem, isActive && styles.tabItemActive]}
            onPress={() => onChange(tab)}
            onLayout={(e) => {
              tabX.current[tab] = e.nativeEvent.layout.x;
            }}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
          >
            {/* Every label keeps the same size and stays on one line. */}
            <Text style={[styles.tabText, isActive && styles.tabTextActive]} numberOfLines={1}>
              {lh(TAB_LABEL_KEY[tab])}
            </Text>
          </TouchableOpacity>
        );
      })}
      </ScrollView>
    </View>
  );
}
