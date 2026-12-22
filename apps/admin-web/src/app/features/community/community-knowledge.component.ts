import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { TohfaActionCardComponent } from '../../shared/tohfa-action-card.component';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';

type CommunityView =
  | 'dashboard'
  | 'knowledge_library'
  | 'communities'
  | 'trainings'
  | 'groups'
  | 'article_details'
  | 'community_details'
  | 'content_details'
  | 'content_replies'
  | 'group_chat'
  | 'create_content'
  | 'create_community'
  | 'create_group';

type ContentTab = 'all' | 'articles' | 'videos' | 'trainings' | 'groups';
type ContentType = 'Article' | 'Video' | 'Training' | 'Announcement' | 'Group Post';
type ContentStatus = 'Published' | 'Pending Review' | 'Draft' | 'Active' | 'Approved';
type CommunityDetailTab = 'overview' | 'members' | 'groups' | 'knowledge' | 'discussions' | 'announcements' | 'settings';
type CommunityStatus = 'Active' | 'Inactive' | 'Archived';

interface KnowledgeItem {
  id: string;
  contentCode: string;
  title: string;
  subtitle: string;
  type: ContentType;
  category: string;
  subCategory: string;
  cropScope: string;
  language: string;
  author: string;
  reviewer: string;
  status: ContentStatus;
  verified: boolean;
  expertVerificationText: string;
  views: number;
  bookmarks: number;
  comments: number;
  publishedAt: string;
  updatedAt: string;
  visibility: string;
  featured: boolean;
  season: string;
  summary: string;
  articleBody: string;
  benefits: string[];
  tags: string[];
  videoSource: string;
  videoUrl: string;
  videoDuration: string;
  videoReady: boolean;
  versionHistory: { timestamp: string; actor: string; label: string }[];
}

interface CommunityRecord {
  id: string;
  name: string;
  zone: string;
  visibility: 'Discoverable' | 'Hidden';
  accessType: 'Open' | 'Invitation-only' | 'Archived';
  members: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  status: CommunityStatus;
  description: string;
}

interface ChatMessageItem {
  id: string;
  sender: string;
  initials: string;
  direction: 'in' | 'out';
  tone: 'amber' | 'green' | 'purple';
  text: string;
  timestamp: string;
}

interface GroupMemberItem {
  id: string;
  name: string;
  initials: string;
  code: string;
  online: boolean;
  tone: 'amber' | 'green' | 'purple' | 'blue' | 'gold';
}

interface FarmerGroupRecord {
  id: string;
  name: string;
  communityId: string;
  communityName: string;
  memberLabel: string;
  members: number;
  status: 'Active' | 'Archived';
  topic: string;
}

interface ArticleMessage {
  id: string;
  sender: string;
  role: string;
  initials: string;
  tone: 'amber' | 'green' | 'purple';
  status: 'Unread' | 'Replied';
  text: string;
  timestamp: string;
}

@Component({
  selector: 'tohfa-community-knowledge',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaKpiCardComponent, TohfaActionCardComponent, TohfaSectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './community-knowledge.component.html',
  styleUrls: ['./community-knowledge.component.css'],
})
export class CommunityKnowledgeComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private querySub?: Subscription | undefined;

  readonly currentView = signal<CommunityView>('dashboard');
  readonly activeTab = signal<ContentTab>('all');
  readonly commDetailTab = signal<CommunityDetailTab>('overview');
  readonly selectedContentId = signal<string>('CNT-003');
  readonly selectedCommunityId = signal<string>('COM-001');
  readonly selectedGroupId = signal<string>('GRP-001');
  readonly openMenuId = signal<string | null>(null);
  readonly toastMessage = signal<string | null>(null);
  readonly chatSearch = signal('');
  readonly adminJustReplied = signal(false);
  readonly chatBlocked = signal(false);
  readonly blockChatModalOpen = signal(false);
  readonly blockChatGroupLabel = signal('');
  groupChatInput = '';

  // Create Content Page State (Article / Announcement / Video / Training)
  readonly createMode = signal<'Article' | 'Announcement' | 'Video' | 'Training'>('Article');
  readonly libraryAddLabel = computed(() => {
    switch (this.activeTab()) {
      case 'articles':
        return 'Add Article';
      case 'videos':
        return 'Add Video';
      case 'trainings':
        return 'Add Training';
      case 'groups':
        return 'Create Group';
      default:
        return 'Add Content';
    }
  });
  readonly cropOptions = ['Tomato', 'Beans', 'Cabbage', 'Carrot', 'Potato', 'Garlic'];
  readonly farmingTypeOptions = ['Natural', 'Organic', 'Bio-dynamic'];
  readonly selectedCrops = signal<string[]>([]);
  readonly selectedFarmingTypes = signal<string[]>(['Organic']);
  readonly attachedFiles = signal<string[]>([]);
  createTitle = '';
  createShortDesc = '';
  createFullDesc = '';
  createCategory = 'Organic';
  createLanguage = 'English';
  createVisibility = 'Everyone';
  createSendTo = 'All';
  createVideoSource = 'Upload';
  createThumbnailName = '';
  createVideoLink = '';
  createSuitableConditions = '';
  createInstructions = '';
  createPrecautions = '';
  createReferences = '';

  // Create Community Page State
  readonly ccCoverPhoto = signal<string | null>(null);
  ccName = '';
  ccDesc = '';
  ccCategory = '';
  ccLanguage = '';
  ccRules = '';
  ccVisibility: '' | 'Discoverable' | 'Hidden' = '';
  ccMembership: '' | 'Open' | 'Invitation-only' = '';
  ccPostPerm = '';
  ccDiscussPerm = '';

  // Create Group Page State
  readonly cgCoverPhoto = signal<string | null>(null);
  readonly farmerPickSearch = signal('');
  readonly farmerPickZone = signal('');
  readonly farmerPickType = signal('');
  readonly selectedFarmerIds = signal<string[]>([]);
  cgName = '';
  cgParentId = '';
  cgDesc = '';
  cgCategory = '';
  cgLanguage = '';
  cgFarmingType = '';
  cgCropInterest = '';
  cgZone = '';
  cgVisibility: '' | 'Discoverable' | 'Hidden' = '';
  cgMembership = '';
  cgWhoCanPost = '';
  cgWhoCanComment = '';
  cgMembersCanInvite = true;
  cgNotifyFarmers = false;

  readonly candidateFarmers = Array.from({ length: 24 }, (_, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const zones = ['Zone A', 'Zone B', 'Zone C', 'Zone D'];
    const types = ['Natural', 'Organic', 'Bio-dynamic'];
    return {
      id: `FMR-001${num}`,
      name: `Demo Farmer ${num}`,
      zone: zones[idx % zones.length] ?? 'Zone A',
      farmingType: types[idx % types.length] ?? 'Organic',
    };
  });

  // Modals
  readonly archiveConfirmComm = signal<CommunityRecord | null>(null);
  readonly deactivateConfirmComm = signal<CommunityRecord | null>(null);
  readonly editCommModalOpen = signal(false);
  editCommId = '';
  editCommName = '';
  editCommZone = 'Ooty';
  editCommVisibility: 'Discoverable' | 'Hidden' = 'Discoverable';
  editCommAccess: 'Open' | 'Invitation-only' = 'Open';

  readonly groupMembers = signal<GroupMemberItem[]>([
    { id: 'M-1', name: 'Ramesh Kumar', initials: 'RK', code: 'FMR-0012', online: true, tone: 'amber' },
    { id: 'M-2', name: 'Selvi', initials: 'S', code: 'FMR-0013', online: true, tone: 'purple' },
    { id: 'M-3', name: 'Meena', initials: 'M', code: 'FMR-0021', online: false, tone: 'green' },
    { id: 'M-4', name: 'Dinesh', initials: 'D', code: 'FMR-0027', online: false, tone: 'blue' },
    { id: 'M-5', name: 'Vijay', initials: 'V', code: 'FMR-0031', online: false, tone: 'gold' },
  ]);

  readonly groupChatMessages = signal<ChatMessageItem[]>([
    {
      id: 'C-1',
      sender: 'Ramesh Kumar (Farmer)',
      initials: 'RK',
      direction: 'in',
      tone: 'amber',
      text: 'Does mulching work for tomato beds too, or only root crops?',
      timestamp: '10 Oct 2026, 09:12',
    },
    {
      id: 'C-2',
      sender: 'Demo TOHFA Admin',
      initials: 'DA',
      direction: 'out',
      tone: 'green',
      text: 'Yes, mulching works well for tomato too — keep a 2-3 inch layer away from the stem.',
      timestamp: '10 Oct 2026, 09:46',
    },
    {
      id: 'C-3',
      sender: 'Selvi (Farmer)',
      initials: 'S',
      direction: 'in',
      tone: 'purple',
      text: 'How often should the mulch layer be replaced?',
      timestamp: '10 Oct 2026, 14:40',
    },
  ]);

  // Uploaded Photo Data URLs (interactive dropzones)
  readonly articleHeroPhoto = signal<string | null>(null);
  readonly articleSeedlingPhoto = signal<string | null>(null);
  readonly communityBannerPhoto = signal<string | null>(null);

  // Knowledge Library Filters & Pagination
  readonly libSearch = signal('');
  readonly libStatusFilter = signal('All');
  readonly libCategoryFilter = signal('All');
  readonly libLanguageFilter = signal('All');
  readonly libPage = signal(1);
  readonly libPageSize = 5;

  // Communities Filters & Pagination
  readonly commSearch = signal('');
  readonly commStatusFilter = signal('All');
  readonly commVisFilter = signal('All');
  readonly commZoneFilter = signal('All');
  readonly commPage = signal(1);
  readonly commPageSize = 5;

  // Trainings Filters & Pagination
  readonly trainSearch = signal('');
  readonly trainCategoryFilter = signal('All');
  readonly trainLanguageFilter = signal('All');
  readonly trainStatusFilter = signal('All');
  readonly trainPage = signal(1);
  readonly trainPageSize = 5;

  // Groups Filters & Pagination
  readonly groupSearch = signal('');
  readonly groupCommFilter = signal('All');
  readonly groupStatusFilter = signal('All');
  readonly groupPage = signal(1);
  readonly groupPageSize = 3;

  // Modals
  readonly addContentOpen = signal(false);
  readonly createCommOpen = signal(false);
  readonly createGroupOpen = signal(false);

  // Add / Edit Content Form State
  editingContentId: string | null = null;
  newContentTitle = '';
  newContentType: ContentType = 'Article';
  newContentLanguage = 'English';
  newContentCategory = 'Organic Farming';
  newContentStatus: ContentStatus = 'Draft';
  newContentSummary = '';

  // Article discussion reply
  newArticleReply = '';

  // New Community Form State
  newCommName = '';
  newCommZone = 'Nilgiris';
  newCommVisibility: 'Discoverable' | 'Hidden' = 'Discoverable';
  newCommAccess: 'Open' | 'Invitation-only' = 'Open';

  // New Group Form State
  newGroupName = '';
  newGroupCommId = 'COM-001';
  newGroupTopic = '';

  readonly articleMessages = signal<ArticleMessage[]>([
    {
      id: 'MSG-1',
      sender: 'Selvi',
      role: 'Farmer',
      initials: 'S',
      tone: 'amber',
      status: 'Unread',
      text: 'How often should the mulch layer be replaced?',
      timestamp: '12 Oct 2026, 14:40',
    },
    {
      id: 'MSG-2',
      sender: 'Ramesh Kumar',
      role: 'Farmer',
      initials: 'R',
      tone: 'green',
      status: 'Replied',
      text: 'Does mulching work for banana beds too, or only root crops?',
      timestamp: '11 Oct 2026, 09:15',
    },
    {
      id: 'MSG-3',
      sender: 'Meena',
      role: 'Farmer',
      initials: 'M',
      tone: 'purple',
      status: 'Replied',
      text: 'Thanks, this helped with my cabbage bed too.',
      timestamp: '10 Oct 2026, 08:45',
    },
  ]);

  // Seeded Communities (5 total, 4 active)
  readonly communities = signal<CommunityRecord[]>([
    {
      id: 'COM-001',
      name: 'Nilgiris Organic Growers',
      zone: 'Ooty',
      visibility: 'Discoverable',
      accessType: 'Open',
      members: 142,
      createdAt: '1 Feb 2026',
      createdBy: 'Demo TOHFA Admin',
      updatedAt: '20 Oct 2026',
      status: 'Active',
      description: 'Core organic horticulture collective across Ooty cluster.',
    },
    {
      id: 'COM-002',
      name: 'Coonoor Spice Collective',
      zone: 'Coonoor',
      visibility: 'Discoverable',
      accessType: 'Open',
      members: 58,
      createdAt: '05 Feb 2026',
      createdBy: 'Demo TOHFA Admin',
      updatedAt: '18 Oct 2026',
      status: 'Active',
      description: 'Clove, pepper, and cardamom organic growers around Coonoor.',
    },
    {
      id: 'COM-003',
      name: 'Kotagiri Tea Farmers',
      zone: 'Kotagiri',
      visibility: 'Hidden',
      accessType: 'Archived',
      members: 31,
      createdAt: '19 Mar 2026',
      createdBy: 'Super Admin',
      updatedAt: '12 Aug 2026',
      status: 'Archived',
      description: 'Archived seasonal collective for Kotagiri smallholder estates.',
    },
    {
      id: 'COM-004',
      name: 'Wellington Vegetable Network',
      zone: 'Wellington',
      visibility: 'Discoverable',
      accessType: 'Invitation-only',
      members: 86,
      createdAt: '22 Apr 2026',
      createdBy: 'Super Admin',
      updatedAt: '19 Oct 2026',
      status: 'Active',
      description: 'High-altitude root & brassica farmers selling through TOHFA.',
    },
    {
      id: 'COM-005',
      name: 'Avalanche Organic Circle',
      zone: 'Nilgiris',
      visibility: 'Discoverable',
      accessType: 'Open',
      members: 24,
      createdAt: '10 Jun 2026',
      createdBy: 'Demo TOHFA Admin',
      updatedAt: '15 Oct 2026',
      status: 'Active',
      description: 'Zero-chemical watershed restoration & organic certification peer group.',
    },
  ]);

  // Seeded Farmer Groups (8 total, 7 active)
  readonly groups = signal<FarmerGroupRecord[]>([
    {
      id: 'GRP-001',
      name: 'Tomato Growers Circle',
      communityId: 'COM-001',
      communityName: 'Nilgiris Organic Growers',
      memberLabel: '24 farmers',
      members: 24,
      status: 'Active',
      topic: 'Leaf curl & greenhouse IPM',
    },
    {
      id: 'GRP-002',
      name: 'Organic Certification Prep',
      communityId: 'COM-001',
      communityName: 'Nilgiris Organic Growers',
      memberLabel: '18 farmers',
      members: 18,
      status: 'Active',
      topic: 'NPOP & PGS audit readiness',
    },
    {
      id: 'GRP-003',
      name: 'Cardamom Spice Group',
      communityId: 'COM-002',
      communityName: 'Coonoor Spice Collective',
      memberLabel: '14 farmers',
      members: 14,
      status: 'Active',
      topic: 'Shade regulation & curing',
    },
    {
      id: 'GRP-004',
      name: 'Hill Carrot & Potato Guild',
      communityId: 'COM-004',
      communityName: 'Wellington Vegetable Network',
      memberLabel: '29 farmers',
      members: 29,
      status: 'Active',
      topic: 'Seed tuber quality & cold storage',
    },
    {
      id: 'GRP-005',
      name: 'Coonoor Organic Farmers',
      communityId: 'COM-002',
      communityName: 'Coonoor Spice Collective',
      memberLabel: '22 farmers',
      members: 22,
      status: 'Active',
      topic: 'Mulching & water retention',
    },
    {
      id: 'GRP-006',
      name: 'Watershed Composting Unit',
      communityId: 'COM-005',
      communityName: 'Avalanche Organic Circle',
      memberLabel: '16 farmers',
      members: 16,
      status: 'Active',
      topic: 'Vermicompost & bio-slurry prep',
    },
    {
      id: 'GRP-007',
      name: 'Nilgiri Garlic Cluster',
      communityId: 'COM-004',
      communityName: 'Wellington Vegetable Network',
      memberLabel: '19 farmers',
      members: 19,
      status: 'Active',
      topic: 'GI-tagged Malai Poondu grading',
    },
    {
      id: 'GRP-008',
      name: 'Kotagiri Smallholder Legacy',
      communityId: 'COM-003',
      communityName: 'Kotagiri Tea Farmers',
      memberLabel: '11 farmers',
      members: 11,
      status: 'Archived',
      topic: 'Archived seasonal coordination group',
    },
  ]);

  // Seeded Knowledge Content Items (12 total)
  readonly contentItems = signal<KnowledgeItem[]>([
    {
      id: 'CNT-001',
      contentCode: 'CNT-001 · version 1',
      title: 'Tomato leaf curl management',
      subtitle: 'Field Guide',
      type: 'Article',
      category: 'Crop Advisory',
      subCategory: 'Tomato',
      cropScope: 'Crop-specific',
      language: 'English',
      author: 'Priya S',
      reviewer: 'Dr. Ramesh K',
      status: 'Draft',
      verified: true,
      expertVerificationText: 'Verified (Crop Advisory)',
      views: 214,
      bookmarks: 12,
      comments: 5,
      publishedAt: '14 Oct 2026, 10:30',
      updatedAt: '14 Oct 2026',
      visibility: 'Everyone',
      featured: true,
      season: 'Kharif & Rabi',
      summary: 'Integrated whitefly vector control, neem oil spray scheduling, and tolerant seedling selection for Nilgiris tomato clusters.',
      articleBody:
        'Tomato leaf curl virus spreads rapidly through whitefly vectors in warm dry intervals. Prevent outbreaks early by using nylon mesh nursery covers, installing yellow sticky traps at canopy height, and spraying cold-pressed 3% neem oil every 10 days.',
      benefits: [
        'Reduces early whitefly vector colonization',
        'Preserves beneficial pollinators & predators',
        'Prevents sudden yield loss during flowering',
        'Compatible with NPOP & PGS organic protocols',
      ],
      tags: ['Tomato', 'Leaf Curl', 'IPM', 'Organic Advisory'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/tomato-ipm',
      videoDuration: '12 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '14 Oct 2026, 10:15', actor: 'Priya S', label: 'Version 1: Created' }],
    },
    {
      id: 'CNT-002',
      contentCode: 'CNT-002 · version 1',
      title: 'Tomato leaf curl management',
      subtitle: 'Video 12m',
      type: 'Video',
      category: 'Crop Advisory',
      subCategory: 'Tomato',
      cropScope: 'Crop-specific',
      language: 'English',
      author: 'Dr. Ramesh K',
      reviewer: 'Super Admin',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 198,
      bookmarks: 18,
      comments: 7,
      publishedAt: '14 Oct 2026, 09:00',
      updatedAt: '14 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'All Seasons',
      summary: 'Step-by-step demonstration on installing yellow sticky traps and pruning early infected shoots.',
      articleBody:
        'Watch this field walkthrough demonstrating correct trap height placement, organic soapy neem formulation mixing, and rogueing heavily infected seedlings before whitefly dispersal.',
      benefits: [
        'Clear visual demonstration for field staff',
        'Trap density guidelines per acre',
        'Zero synthetic pesticide residues',
      ],
      tags: ['Video Guide', 'Tomato', 'Trap Setup'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/tomato-leaf-curl',
      videoDuration: '12 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '14 Oct 2026, 09:00', actor: 'Dr. Ramesh K', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-003',
      contentCode: 'CNT-012 · version 1',
      title: 'Mulching for water retention',
      subtitle: 'Pending review',
      type: 'Article',
      category: 'Organic Farming',
      subCategory: '—',
      cropScope: 'Not crop-specific',
      language: 'English',
      author: 'Demo TOHFA Admin',
      reviewer: '—',
      status: 'Draft',
      verified: false,
      expertVerificationText: 'Not required (not crop-specific)',
      views: 214,
      bookmarks: 12,
      comments: 5,
      publishedAt: '12 Oct 2026, 14:00',
      updatedAt: '13 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Not configured',
      summary: 'A demonstration of organic practices.',
      articleBody:
        'Mulching is an effective and simple practice to retain soil moisture, reduce evaporation and improve soil health. It helps in maintaining a stable soil temperature and suppresses weed growth.',
      benefits: [
        'Retains soil moisture for longer periods',
        'Reduces irrigation frequency',
        'Suppresses weed growth',
        'Improves soil organic matter',
        'Supports healthier crop growth and yield',
      ],
      tags: ['Mulching', 'Water Retention', 'Soil Health', 'Sustainable Farming'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/organic',
      videoDuration: '15 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '13 Oct 2026, 09:00', actor: 'Demo TOHFA Admin', label: 'Version 1: Created' }],
    },
    {
      id: 'CNT-004',
      contentCode: 'CNT-004 · version 1',
      title: 'New fair-price ceiling for Q4',
      subtitle: 'Platform Notice',
      type: 'Announcement',
      category: 'Platform Updates',
      subCategory: 'All Zones',
      cropScope: 'Not crop-specific',
      language: 'English',
      author: 'Super Admin',
      reviewer: 'Finance Lead',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Admin Approved',
      views: 162,
      bookmarks: 4,
      comments: 6,
      publishedAt: '12 Oct 2026, 11:00',
      updatedAt: '12 Oct 2026',
      visibility: 'Everyone',
      featured: true,
      season: 'Q4 2026',
      summary: 'Revised Q4 minimum procurement floor prices for Grade-A organic carrot, potato, and Ooty garlic lots.',
      articleBody:
        'TOHFA announces updated fair-price ceilings across all Nilgiris collection centers effective October 15, ensuring minimum farm-gate realization on Grade-A certified organic vegetables.',
      benefits: ['Guaranteed Q4 price floor protection', 'Transparent grade-wise payout schedule', 'Instant settlement within 48 hours'],
      tags: ['Pricing', 'Q4 Policy', 'Fair Trade'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/q4-pricing',
      videoDuration: '5 min 20 s',
      videoReady: true,
      versionHistory: [{ timestamp: '12 Oct 2026, 11:00', actor: 'Super Admin', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-005',
      contentCode: 'CNT-005 · version 1',
      title: 'Coonoor Organic Growers',
      subtitle: '142 members',
      type: 'Group Post',
      category: 'Farmer Discussions',
      subCategory: 'Coonoor Cluster',
      cropScope: 'Not crop-specific',
      language: 'English',
      author: 'Demo TOHFA Admin',
      reviewer: 'Community Moderator',
      status: 'Active',
      verified: true,
      expertVerificationText: 'Not required (not crop-specific)',
      views: 92,
      bookmarks: 6,
      comments: 8,
      publishedAt: '13 Oct 2026, 16:00',
      updatedAt: '13 Oct 2026',
      visibility: 'Community Members',
      featured: false,
      season: 'Not configured',
      summary: 'Community discussion thread sharing local field photos of mulching trials across Coonoor terrace farms.',
      articleBody:
        'Farmers across Coonoor shared encouraging results from combining vetiver grass mulch strips with drip lines on terrace vegetable beds during dry weeks.',
      benefits: ['Shared peer-verified terrace results', 'Zero erosion during heavy showers', 'Lower weed management labour'],
      tags: ['Coonoor', 'Community Trial', 'Mulching'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/coonoor-trial',
      videoDuration: '8 min 10 s',
      videoReady: true,
      versionHistory: [{ timestamp: '13 Oct 2026, 16:00', actor: 'Demo TOHFA Admin', label: 'Version 1: Created' }],
    },
    {
      id: 'CNT-006',
      contentCode: 'CNT-006 · version 1',
      title: 'Early blight prevention in hill potatoes',
      subtitle: 'Training Module · 25m',
      type: 'Training',
      category: 'Pest Management',
      subCategory: 'Potato',
      cropScope: 'Crop-specific',
      language: 'Tamil',
      author: 'Kavitha M',
      reviewer: 'Dr. Ramesh K',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 145,
      bookmarks: 21,
      comments: 4,
      publishedAt: '10 Oct 2026, 11:30',
      updatedAt: '10 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Monsoon',
      summary: 'Audio-visual Tamil training module covering copper-free organic foliar sprays and ridge spacing.',
      articleBody:
        'Complete Tamil walkthrough for hill potato farmers covering blight scouting, canopy airflow spacing, and bio-fungicide Trichoderma sprays.',
      benefits: ['Protects hill potato foliage', 'Reduces storage tuber rot', 'Tamil voice narration included'],
      tags: ['Potato', 'Early Blight', 'Tamil Training'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/potato-blight',
      videoDuration: '25 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '10 Oct 2026, 11:30', actor: 'Kavitha M', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-007',
      contentCode: 'CNT-007 · version 1',
      title: 'Vermicompost pit preparation workshop',
      subtitle: 'Video 18m',
      type: 'Video',
      category: 'Soil & Water',
      subCategory: 'Composting',
      cropScope: 'Not crop-specific',
      language: 'Tamil',
      author: 'Arun Kumar',
      reviewer: 'Super Admin',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 131,
      bookmarks: 15,
      comments: 3,
      publishedAt: '09 Oct 2026, 10:00',
      updatedAt: '09 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'All Seasons',
      summary: 'Practical demonstration on layering green waste, cow dung slurry, and Eisenia fetida earthworms.',
      articleBody:
        'Step-by-step pit bed layering workshop helping farmer groups turn farm residues into nutrient-dense organic vermicompost within 60 days.',
      benefits: ['Cuts external fertilizer spend', 'Boosts microbial soil diversity', '60-day turnaround'],
      tags: ['Vermicompost', 'Soil Fertility', 'Workshop'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/vermicompost',
      videoDuration: '18 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '09 Oct 2026, 10:00', actor: 'Arun Kumar', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-008',
      contentCode: 'CNT-008 · version 1',
      title: 'Organic garlic curing & grading standards',
      subtitle: 'SOP Guide',
      type: 'Article',
      category: 'Crop Advisory',
      subCategory: 'Garlic',
      cropScope: 'Crop-specific',
      language: 'English',
      author: 'Priya S',
      reviewer: 'Quality Lead',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 118,
      bookmarks: 11,
      comments: 2,
      publishedAt: '08 Oct 2026, 15:20',
      updatedAt: '08 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Post-Harvest',
      summary: 'Moisture thresholds and Grade A/B/C sorting norms for TOHFA procurement centers.',
      articleBody:
        'Proper shade curing of Ooty Malai Poondu reduces post-harvest fungal loss and guarantees Grade-A wholesale buyer acceptance.',
      benefits: ['Improves Grade-A share by 25%', 'Extends shelf life in warehouse', 'Standardizes farm sorting'],
      tags: ['Garlic', 'Grading', 'Post-Harvest'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/garlic-sop',
      videoDuration: '10 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '08 Oct 2026, 15:20', actor: 'Priya S', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-009',
      contentCode: 'CNT-009 · version 1',
      title: 'Audit season starts 15 Oct',
      subtitle: 'Dispatch & Audit Notice',
      type: 'Announcement',
      category: 'Platform Updates',
      subCategory: 'Main Warehouse',
      cropScope: 'Not crop-specific',
      language: 'English',
      author: 'Demo TOHFA Admin',
      reviewer: 'Super Admin',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Admin Approved',
      views: 109,
      bookmarks: 2,
      comments: 1,
      publishedAt: '28 Sep 2026, 09:30',
      updatedAt: '07 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Oct 2026',
      summary: 'Annual PGS/NPOP field audit window notice for Ooty and Coonoor clusters.',
      articleBody:
        'Internal field auditors will visit registered organic plots starting 15 Oct 2026. Ensure soil test slips and input purchase logs are up to date.',
      benefits: ['Smooth certification renewal', 'On-site plot verification', 'Zero market suspension'],
      tags: ['Audit', 'Certification', 'Schedule'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/audit-notice',
      videoDuration: '4 min 30 s',
      videoReady: true,
      versionHistory: [{ timestamp: '28 Sep 2026, 09:30', actor: 'Demo TOHFA Admin', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-013',
      contentCode: 'CNT-013 · version 1',
      title: 'Bio-fertilizer & Panchagavya preparation lab',
      subtitle: 'Field Workshop · 45m',
      type: 'Training',
      category: 'Organic Farming',
      subCategory: 'Ooty Cluster',
      cropScope: 'Not crop-specific',
      language: 'Tamil',
      author: 'Dr. Ramesh K',
      reviewer: 'Super Admin',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 194,
      bookmarks: 34,
      comments: 9,
      publishedAt: '11 Oct 2026, 10:00',
      updatedAt: '11 Oct 2026',
      visibility: 'Everyone',
      featured: true,
      season: 'All Seasons',
      summary: 'Hands-on training covering farm-level preparation, fermentation milestones, and foliar dilution ratios.',
      articleBody:
        'Step-by-step field workshop demonstrating aerobic microbial culturing, dilution schedules, and soil drench intervals for Nilgiri vegetables.',
      benefits: ['Reduces purchased input cost', 'Boosts root rhizosphere health', 'Zero synthetic residues'],
      tags: ['Panchagavya', 'Training', 'Ooty'],
      videoSource: 'Upload',
      videoUrl: 'https://video.example.org/panchagavya-lab',
      videoDuration: '45 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '11 Oct 2026, 10:00', actor: 'Dr. Ramesh K', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-014',
      contentCode: 'CNT-014 · version 1',
      title: 'Post-harvest cold chain & crate sanitation',
      subtitle: 'Practical Session · 20m',
      type: 'Training',
      category: 'Crop Advisory',
      subCategory: 'Coonoor Warehouse',
      cropScope: 'Crop-specific',
      language: 'English',
      author: 'Priya S',
      reviewer: '—',
      status: 'Pending Review',
      verified: false,
      expertVerificationText: 'Pending Expert Review',
      views: 76,
      bookmarks: 11,
      comments: 2,
      publishedAt: '14 Oct 2026, 15:15',
      updatedAt: '14 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Winter',
      summary: 'Warehouse intake sanitation standards and pre-cooling crate stacking guidelines for cluster leads.',
      articleBody:
        'Practical SOP walkthrough on sanitizing reusable harvest crates, pre-cooling leafy greens, and maintaining cold-room hygiene.',
      benefits: ['Cuts transit spoilage below 3%', 'Standardizes hub intake quality'],
      tags: ['Cold Chain', 'Training', 'Coonoor'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/crate-sanitation',
      videoDuration: '20 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '14 Oct 2026, 15:15', actor: 'Priya S', label: 'Version 1: Submitted for Review' }],
    },
    {
      id: 'CNT-010',
      contentCode: 'CNT-010 · version 1',
      title: 'Natural predator release for aphid control',
      subtitle: 'Field Advisory',
      type: 'Article',
      category: 'Pest Management',
      subCategory: 'Brassicas',
      cropScope: 'Crop-specific',
      language: 'English',
      author: 'Dr. Ramesh K',
      reviewer: '—',
      status: 'Pending Review',
      verified: false,
      expertVerificationText: 'Pending Expert Review',
      views: 61,
      bookmarks: 5,
      comments: 2,
      publishedAt: '05 Oct 2026, 13:10',
      updatedAt: '05 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Winter',
      summary: 'Draft advisory on conserving ladybird beetles along cabbage and broccoli border rows.',
      articleBody:
        'Planting flowering marigold & mustard strips every 10 rows attracts beneficial hoverflies and ladybird beetles that keep cabbage aphid populations below threshold.',
      benefits: ['Biological aphid suppression', 'No chemical residue on brassicas', 'Supports biodiversity'],
      tags: ['Bio-Control', 'Brassicas', 'Beneficial Insects'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/aphid-biocontrol',
      videoDuration: '11 min 15 s',
      videoReady: true,
      versionHistory: [{ timestamp: '05 Oct 2026, 13:10', actor: 'Dr. Ramesh K', label: 'Version 1: Submitted for review' }],
    },
    {
      id: 'CNT-011',
      contentCode: 'CNT-011 · version 1',
      title: 'PGS-India inspection checklist 2026',
      subtitle: 'Training Deck · 30m',
      type: 'Training',
      category: 'Platform Updates',
      subCategory: 'Certification',
      cropScope: 'Not crop-specific',
      language: 'English',
      author: 'Meena R',
      reviewer: 'Audit Lead',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Expert Verified',
      views: 127,
      bookmarks: 19,
      comments: 6,
      publishedAt: '04 Oct 2026, 14:45',
      updatedAt: '04 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Not configured',
      summary: 'Interactive training checklist for farmer group coordinators ahead of peer organic audits.',
      articleBody:
        'Step-by-step verification guide for farmer local groups completing annual PGS-India peer review forms, buffer zone inspections, and seed log verification.',
      benefits: ['100% audit checklist accuracy', 'Faster certificate issuance', 'Peer-reviewed quality'],
      tags: ['PGS-India', 'Training', 'Checklist'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/pgs-checklist',
      videoDuration: '30 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '04 Oct 2026, 14:45', actor: 'Meena R', label: 'Version 1: Published' }],
    },
    {
      id: 'CNT-012',
      contentCode: 'CNT-012 · version 1',
      title: 'Seed exchange schedule announcement',
      subtitle: 'Cluster Notice',
      type: 'Announcement',
      category: 'Platform Updates',
      subCategory: 'Wellington',
      cropScope: 'Not crop-specific',
      language: 'Tamil',
      author: 'Super Admin',
      reviewer: 'Super Admin',
      status: 'Published',
      verified: true,
      expertVerificationText: 'Admin Approved',
      views: 89,
      bookmarks: 7,
      comments: 3,
      publishedAt: '02 Oct 2026, 10:00',
      updatedAt: '02 Oct 2026',
      visibility: 'Everyone',
      featured: false,
      season: 'Q4 2026',
      summary: 'Quarterly heirloom vegetable seed exchange dates at Wellington cluster hub.',
      articleBody:
        'Members can deposit excess heirloom carrot, bean, and greens seeds at Wellington collection hub every second Saturday morning.',
      benefits: ['Preserves heritage seed lines', 'Lowers member seed input costs', 'Open to all active clusters'],
      tags: ['Heirloom Seeds', 'Wellington', 'Exchange'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/seed-exchange',
      videoDuration: '6 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: '02 Oct 2026, 10:00', actor: 'Super Admin', label: 'Version 1: Published' }],
    },
  ]);

  // Selected items for Detail Views
  readonly activeContentItem = computed(
    () => this.contentItems().find((i) => i.id === this.selectedContentId()) ?? this.contentItems()[0] ?? null
  );

  readonly activeCommunity = computed(
    () => this.communities().find((c) => c.id === this.selectedCommunityId()) ?? this.communities()[0] ?? null
  );

  readonly activeCommunityGroups = computed(() => {
    const comm = this.activeCommunity();
    if (!comm) return [];
    const matching = this.groups().filter((g) => g.communityId === comm.id);
    return matching.length > 0 ? matching : this.groups().slice(0, 2);
  });

  // Derived Dashboard KPIs
  readonly activeCommunitiesCount = computed(() => this.communities().filter((c) => c.status === 'Active').length);
  readonly activeGroupsCount = computed(() => this.groups().filter((g) => g.status === 'Active').length);
  readonly announcementsCount = computed(() => this.contentItems().filter((i) => i.type === 'Announcement').length + 2);
  readonly unverifiedCount = computed(() => this.contentItems().filter((i) => !i.verified).length);
  readonly discussionsCount = computed(() => 8);
  readonly mostViewedItem = computed(() => {
    const items = this.contentItems();
    return items.reduce<KnowledgeItem | null>((best, curr) => (!best || curr.views > best.views ? curr : best), null);
  });

  // Filtered & Paged Knowledge Library
  readonly filteredContentItems = computed(() => {
    const tab = this.activeTab();
    const q = this.libSearch().trim().toLowerCase();
    const status = this.libStatusFilter();
    const category = this.libCategoryFilter();
    const lang = this.libLanguageFilter();

    return this.contentItems().filter((item) => {
      if (tab === 'articles' && item.type !== 'Article' && item.type !== 'Announcement') return false;
      if (tab === 'videos' && item.type !== 'Video') return false;
      if (tab === 'trainings' && item.type !== 'Training') return false;
      if (tab === 'groups' && item.type !== 'Group Post') return false;

      if (q && !`${item.title} ${item.category} ${item.author} ${item.subCategory}`.toLowerCase().includes(q)) return false;
      if (status !== 'All' && item.status !== status) return false;
      if (category !== 'All' && item.category !== category) return false;
      if (lang !== 'All' && item.language !== lang) return false;
      return true;
    });
  });

  readonly libTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredContentItems().length / this.libPageSize)));
  readonly libPageNumbers = computed(() => Array.from({ length: this.libTotalPages() }, (_, i) => i + 1));
  readonly pagedContentItems = computed(() => {
    const page = Math.min(this.libPage(), this.libTotalPages());
    const start = (page - 1) * this.libPageSize;
    return this.filteredContentItems().slice(start, start + this.libPageSize);
  });
  readonly libRangeStart = computed(() =>
    this.filteredContentItems().length === 0 ? 0 : (Math.min(this.libPage(), this.libTotalPages()) - 1) * this.libPageSize + 1
  );
  readonly libRangeEnd = computed(() =>
    Math.min(Math.min(this.libPage(), this.libTotalPages()) * this.libPageSize, this.filteredContentItems().length)
  );

  // Filtered & Paged Communities
  readonly filteredCommunities = computed(() => {
    const q = this.commSearch().trim().toLowerCase();
    const status = this.commStatusFilter();
    const vis = this.commVisFilter();
    const zone = this.commZoneFilter();

    return this.communities().filter((c) => {
      if (q && !`${c.name} ${c.zone}`.toLowerCase().includes(q)) return false;
      if (status !== 'All' && c.status !== status) return false;
      if (vis !== 'All' && c.visibility !== vis) return false;
      if (zone !== 'All' && c.zone !== zone) return false;
      return true;
    });
  });

  readonly commTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredCommunities().length / this.commPageSize)));
  readonly commPageNumbers = computed(() => Array.from({ length: this.commTotalPages() }, (_, i) => i + 1));
  readonly pagedCommunities = computed(() => {
    const page = Math.min(this.commPage(), this.commTotalPages());
    const start = (page - 1) * this.commPageSize;
    return this.filteredCommunities().slice(start, start + this.commPageSize);
  });
  readonly commRangeStart = computed(() =>
    this.filteredCommunities().length === 0 ? 0 : (Math.min(this.commPage(), this.commTotalPages()) - 1) * this.commPageSize + 1
  );
  readonly commRangeEnd = computed(() =>
    Math.min(Math.min(this.commPage(), this.commTotalPages()) * this.commPageSize, this.filteredCommunities().length)
  );

  // Filtered & Paged Trainings Screen
  readonly filteredTrainings = computed(() => {
    const q = this.trainSearch().trim().toLowerCase();
    const cat = this.trainCategoryFilter();
    const lang = this.trainLanguageFilter();
    const status = this.trainStatusFilter();

    return this.contentItems().filter((item) => {
      if (item.type !== 'Training') return false;
      if (q && !`${item.title} ${item.category} ${item.subCategory} ${item.author}`.toLowerCase().includes(q)) return false;
      if (cat !== 'All' && item.category !== cat) return false;
      if (lang !== 'All' && item.language !== lang) return false;
      if (status !== 'All' && item.status !== status) return false;
      return true;
    });
  });

  readonly trainTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredTrainings().length / this.trainPageSize)));
  readonly trainPageNumbers = computed(() => Array.from({ length: this.trainTotalPages() }, (_, i) => i + 1));
  readonly pagedTrainings = computed(() => {
    const page = Math.min(this.trainPage(), this.trainTotalPages());
    const start = (page - 1) * this.trainPageSize;
    return this.filteredTrainings().slice(start, start + this.trainPageSize);
  });
  readonly trainRangeStart = computed(() =>
    this.filteredTrainings().length === 0 ? 0 : (Math.min(this.trainPage(), this.trainTotalPages()) - 1) * this.trainPageSize + 1
  );
  readonly trainRangeEnd = computed(() =>
    Math.min(Math.min(this.trainPage(), this.trainTotalPages()) * this.trainPageSize, this.filteredTrainings().length)
  );

  // Filtered & Paged Groups
  readonly filteredGroups = computed(() => {
    const q = this.groupSearch().trim().toLowerCase();
    const commId = this.groupCommFilter();
    const status = this.groupStatusFilter();

    return this.groups().filter((g) => {
      if (q && !`${g.name} ${g.communityName} ${g.topic}`.toLowerCase().includes(q)) return false;
      if (commId !== 'All' && g.communityId !== commId) return false;
      if (status !== 'All' && g.status !== status) return false;
      return true;
    });
  });

  readonly groupTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredGroups().length / this.groupPageSize)));
  readonly groupPageNumbers = computed(() => Array.from({ length: this.groupTotalPages() }, (_, i) => i + 1));
  readonly pagedGroups = computed(() => {
    const page = Math.min(this.groupPage(), this.groupTotalPages());
    const start = (page - 1) * this.groupPageSize;
    return this.filteredGroups().slice(start, start + this.groupPageSize);
  });
  readonly groupRangeStart = computed(() =>
    this.filteredGroups().length === 0 ? 0 : (Math.min(this.groupPage(), this.groupTotalPages()) - 1) * this.groupPageSize + 1
  );
  readonly groupRangeEnd = computed(() =>
    Math.min(Math.min(this.groupPage(), this.groupTotalPages()) * this.groupPageSize, this.filteredGroups().length)
  );

  readonly filteredChatMessages = computed(() => {
    const q = this.chatSearch().trim().toLowerCase();
    const list = this.groupChatMessages();
    if (!q) return list;
    return list.filter((m) => `${m.sender} ${m.text}`.toLowerCase().includes(q));
  });

  readonly activeChatGroup = computed(
    () => this.groups().find((g) => g.id === this.selectedGroupId()) ?? this.groups()[0] ?? null
  );

  readonly filteredCandidateFarmers = computed(() => {
    const q = this.farmerPickSearch().trim().toLowerCase();
    const zone = this.farmerPickZone();
    const ftype = this.farmerPickType();
    return this.candidateFarmers.filter((f) => {
      if (q && !`${f.id} ${f.name}`.toLowerCase().includes(q)) return false;
      if (zone && f.zone !== zone) return false;
      if (ftype && f.farmingType !== ftype) return false;
      return true;
    });
  });

  selectedParentCommunityName(): string {
    if (!this.cgParentId) return '';
    return this.communities().find((c) => c.id === this.cgParentId)?.name ?? '';
  }

  ngOnInit(): void {
    this.querySub = this.route.queryParams.subscribe((params) => {
      const view = params['view'] as CommunityView | undefined;
      const id = params['id'] as string | undefined;
      const typeParam = params['type'] as string | undefined;

      const tabParam = params['tab'] as ContentTab | undefined;

      if (
        view === 'knowledge_library' ||
        view === 'communities' ||
        view === 'trainings' ||
        view === 'groups' ||
        view === 'article_details' ||
        view === 'community_details' ||
        view === 'content_details' ||
        view === 'content_replies' ||
        view === 'group_chat' ||
        view === 'create_content' ||
        view === 'create_community' ||
        view === 'create_group'
      ) {
        this.currentView.set(view);
        if (view === 'trainings') {
          this.activeTab.set('trainings');
        } else if (view === 'groups') {
          this.activeTab.set('groups');
        } else if (view === 'knowledge_library') {
          if (tabParam === 'articles' || tabParam === 'videos' || tabParam === 'all') {
            this.activeTab.set(tabParam);
          } else if (this.activeTab() === 'trainings' || this.activeTab() === 'groups') {
            this.activeTab.set('all');
          }
        }
      } else {
        this.currentView.set('dashboard');
      }

      if (view === 'create_content') {
        const mode: 'Article' | 'Announcement' | 'Video' | 'Training' =
          typeParam === 'Video'
            ? 'Video'
            : typeParam === 'Training'
              ? 'Training'
              : typeParam === 'Announcement'
                ? 'Announcement'
                : 'Article';
        this.switchCreateMode(mode);
      }

      if (id) {
        if (view === 'community_details') {
          this.selectedCommunityId.set(id);
        } else if (view === 'group_chat') {
          this.selectedGroupId.set(id);
        } else {
          this.selectedContentId.set(id);
        }
      }

      this.openMenuId.set(null);
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
  }

  navigateTo(view: CommunityView, id?: string): void {
    this.openMenuId.set(null);
    if (view === 'dashboard') {
      void this.router.navigate(['/community']);
      return;
    }
    const queryParams: Record<string, string> = { view };
    if (id) {
      queryParams['id'] = id;
    }
    void this.router.navigate(['/community'], { queryParams });
  }

  openArticleDetails(id: string): void {
    this.selectedContentId.set(id);
    this.navigateTo('article_details', id);
  }

  openContentDetails(id: string): void {
    this.selectedContentId.set(id);
    this.navigateTo('content_details', id);
  }

  openContentReplies(id: string): void {
    this.selectedContentId.set(id);
    this.navigateTo('content_replies', id);
  }

  openGroupChat(groupId: string): void {
    this.selectedGroupId.set(groupId);
    this.navigateTo('group_chat', groupId);
  }

  openCommunityDetails(id: string): void {
    this.selectedCommunityId.set(id);
    this.commDetailTab.set('overview');
    this.navigateTo('community_details', id);
  }

  openCommunityMembers(id: string): void {
    this.selectedCommunityId.set(id);
    this.commDetailTab.set('members');
    this.navigateTo('community_details', id);
  }

  openArchiveConfirm(comm: CommunityRecord): void {
    this.openMenuId.set(null);
    this.archiveConfirmComm.set(comm);
  }

  confirmArchiveCommunity(id: string): void {
    this.communities.update((list) =>
      list.map((c) =>
        c.id === id
          ? {
              ...c,
              status: 'Archived',
              accessType: 'Archived',
              updatedAt: 'Today',
            }
          : c
      )
    );
    this.archiveConfirmComm.set(null);
    this.showToast('Community moved to archive.');
  }

  openDeactivateConfirm(comm: CommunityRecord): void {
    this.openMenuId.set(null);
    this.deactivateConfirmComm.set(comm);
  }

  confirmDeactivateCommunity(id: string): void {
    this.communities.update((list) =>
      list.map((c) => (c.id === id ? { ...c, status: 'Inactive', updatedAt: 'Today' } : c))
    );
    this.deactivateConfirmComm.set(null);
    this.showToast('Community deactivated.');
  }

  restoreCommunity(id: string): void {
    this.openMenuId.set(null);
    this.communities.update((list) =>
      list.map((c) =>
        c.id === id
          ? {
              ...c,
              status: 'Active',
              accessType: c.accessType === 'Archived' ? 'Open' : c.accessType,
              updatedAt: 'Today',
            }
          : c
      )
    );
    this.showToast('Community restored to Active.');
  }

  openEditCommunityModal(comm: CommunityRecord): void {
    this.openMenuId.set(null);
    this.editCommId = comm.id;
    this.editCommName = comm.name;
    this.editCommZone = comm.zone;
    this.editCommVisibility = comm.visibility;
    this.editCommAccess = comm.accessType === 'Archived' ? 'Open' : comm.accessType;
    this.editCommModalOpen.set(true);
  }

  submitEditCommunity(): void {
    const name = this.editCommName.trim();
    if (!name) {
      this.showToast('Please enter a community name.');
      return;
    }
    this.communities.update((list) =>
      list.map((c) =>
        c.id === this.editCommId
          ? {
              ...c,
              name,
              zone: this.editCommZone,
              visibility: this.editCommVisibility,
              accessType: this.editCommAccess,
              updatedAt: 'Today',
            }
          : c
      )
    );
    this.editCommModalOpen.set(false);
    this.showToast(`Updated "${name}".`);
  }

  sendGroupChatMessage(): void {
    const text = this.groupChatInput.trim();
    if (!text) return;

    this.groupChatMessages.update((msgs) => [
      ...msgs,
      {
        id: `C-${msgs.length + 1}`,
        sender: 'Demo TOHFA Admin',
        initials: 'DA',
        direction: 'out',
        tone: 'green',
        text,
        timestamp: 'Just now',
      },
    ]);
    this.groupChatInput = '';
    this.adminJustReplied.set(true);
    this.showToast('Reply sent to group chat.');
  }

  selectTab(tab: ContentTab): void {
    this.openMenuId.set(null);
    if (tab === 'groups') {
      this.activeTab.set('groups');
      this.groupPage.set(1);
      this.navigateTo('groups');
      return;
    }
    if (tab === 'trainings') {
      this.activeTab.set('trainings');
      this.trainPage.set(1);
      this.navigateTo('trainings');
      return;
    }
    this.activeTab.set(tab);
    this.libPage.set(1);
    if (this.currentView() !== 'knowledge_library') {
      void this.router.navigate(['/community'], { queryParams: { view: 'knowledge_library', tab } });
    }
  }

  openCreateTraining(): void {
    this.resetCreateForm('Training');
    void this.router.navigate(['/community'], { queryParams: { view: 'create_content', type: 'Training' } });
  }

  resetTrainingFilters(): void {
    this.trainSearch.set('');
    this.trainCategoryFilter.set('All');
    this.trainLanguageFilter.set('All');
    this.trainStatusFilter.set('All');
    this.trainPage.set(1);
  }

  resetLibraryFilters(): void {
    this.libSearch.set('');
    this.libStatusFilter.set('All');
    this.libCategoryFilter.set('All');
    this.libLanguageFilter.set('All');
    this.libPage.set(1);
  }

  resetCommunityFilters(): void {
    this.commSearch.set('');
    this.commStatusFilter.set('All');
    this.commVisFilter.set('All');
    this.commZoneFilter.set('All');
    this.commPage.set(1);
  }

  resetGroupFilters(): void {
    this.groupSearch.set('');
    this.groupCommFilter.set('All');
    this.groupStatusFilter.set('All');
    this.groupPage.set(1);
  }

  toggleMenu(id: string): void {
    this.openMenuId.set(this.openMenuId() === id ? null : id);
  }

  contentTypeIcon(type: ContentType): string {
    switch (type) {
      case 'Video':
        return 'play_circle';
      case 'Training':
        return 'school';
      case 'Announcement':
        return 'campaign';
      case 'Group Post':
        return 'groups';
      default:
        return 'description';
    }
  }

  onPhotoPicked(event: Event, slot: 'hero' | 'seedling' | 'community'): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : null;
      if (!url) return;
      if (slot === 'hero') this.articleHeroPhoto.set(url);
      if (slot === 'seedling') this.articleSeedlingPhoto.set(url);
      if (slot === 'community') this.communityBannerPhoto.set(url);
      this.showToast(`Uploaded ${file.name}.`);
    };
    reader.readAsDataURL(file);
  }

  sendArticleReply(): void {
    const text = this.newArticleReply.trim();
    if (!text) return;

    this.articleMessages.update((msgs) => [
      ...msgs.map((m) => (m.status === 'Unread' ? { ...m, status: 'Replied' as const } : m)),
      {
        id: `MSG-${msgs.length + 1}`,
        sender: 'Super Admin',
        role: 'Admin',
        initials: 'SA',
        tone: 'green',
        status: 'Replied',
        text,
        timestamp: 'Just now',
      },
    ]);
    this.newArticleReply = '';
    this.showToast('Reply posted to farmer discussion.');
  }

  approveAndLog(id: string): void {
    this.contentItems.update((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'Approved',
              reviewer: 'Super Admin',
              verified: true,
              versionHistory: [
                { timestamp: 'Just now', actor: 'Super Admin', label: `Version ${item.versionHistory.length + 1}: Approved` },
                ...item.versionHistory,
              ],
            }
          : item
      )
    );
    this.showToast('Content approved successfully.');
  }

  publishAndLog(id: string): void {
    this.contentItems.update((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'Published',
              reviewer: 'Super Admin',
              verified: true,
              publishedAt: 'Just now',
              versionHistory: [
                { timestamp: 'Just now', actor: 'Super Admin', label: `Version ${item.versionHistory.length + 1}: Published to Library` },
                ...item.versionHistory,
              ],
            }
          : item
      )
    );
    this.showToast('Content published to Knowledge Library.');
  }

  updateContentStatus(id: string, nextStatus: ContentStatus): void {
    this.openMenuId.set(null);
    this.contentItems.update((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: nextStatus,
              verified: nextStatus === 'Published' || nextStatus === 'Approved' ? true : item.verified,
            }
          : item
      )
    );
    this.showToast(`Content status updated to ${nextStatus}.`);
  }

  toggleCommunityStatus(id: string): void {
    this.openMenuId.set(null);
    this.communities.update((list) =>
      list.map((c) => {
        if (c.id !== id) return c;
        const nextStatus = c.status === 'Active' ? 'Archived' : 'Active';
        return {
          ...c,
          status: nextStatus,
          accessType: nextStatus === 'Archived' ? 'Archived' : 'Open',
          updatedAt: 'Today',
        };
      })
    );
    this.showToast('Community status updated.');
  }

  openGroupsForCommunity(communityId: string): void {
    this.openMenuId.set(null);
    this.groupCommFilter.set(communityId);
    this.groupPage.set(1);
    this.navigateTo('groups');
  }

  openCreateGroupForCommunity(communityId: string): void {
    this.openCreateGroupModal();
    this.cgParentId = communityId;
  }

  toggleGroupStatus(id: string): void {
    this.openMenuId.set(null);
    this.groups.update((list) =>
      list.map((g) => (g.id === id ? { ...g, status: g.status === 'Active' ? 'Archived' : 'Active' } : g))
    );
    this.showToast('Group status updated.');
  }

  openAddContentModal(): void {
    const tab = this.activeTab();
    if (tab === 'groups') {
      this.openCreateGroupModal();
      return;
    }
    const mode: 'Article' | 'Announcement' | 'Video' | 'Training' =
      tab === 'videos' ? 'Video' : tab === 'trainings' ? 'Training' : 'Article';
    this.resetCreateForm(mode);
    void this.router.navigate(['/community'], { queryParams: { view: 'create_content', type: mode } });
  }

  openBlockChatModal(label: string): void {
    this.openMenuId.set(null);
    if (this.chatBlocked()) {
      this.unblockChat();
      return;
    }
    this.blockChatGroupLabel.set(label);
    this.blockChatModalOpen.set(true);
  }

  confirmBlockChat(): void {
    this.chatBlocked.set(true);
    this.blockChatModalOpen.set(false);
    this.showToast('Group chat has been blocked.');
  }

  unblockChat(): void {
    this.chatBlocked.set(false);
    this.showToast('Group chat unblocked.');
  }

  switchCreateMode(mode: 'Article' | 'Announcement' | 'Video' | 'Training'): void {
    this.createMode.set(mode);
    if (mode === 'Announcement' && this.createCategory === 'Organic') {
      this.createCategory = 'Platform Updates';
    } else if (mode !== 'Announcement' && this.createCategory === 'Platform Updates') {
      this.createCategory = 'Organic';
    }
  }

  resetCreateForm(mode: 'Article' | 'Announcement' | 'Video' | 'Training'): void {
    this.createMode.set(mode);
    this.createTitle = '';
    this.createShortDesc = '';
    this.createFullDesc = '';
    this.createCategory = mode === 'Announcement' ? 'Platform Updates' : 'Organic';
    this.createLanguage = 'English';
    this.createVisibility = 'Everyone';
    this.createSendTo = 'All';
    this.createVideoSource = 'Upload';
    this.createThumbnailName = '';
    this.createVideoLink = '';
    this.createSuitableConditions = '';
    this.createInstructions = '';
    this.createPrecautions = '';
    this.createReferences = '';
    this.selectedCrops.set([]);
    this.selectedFarmingTypes.set([]);
    this.attachedFiles.set([]);
  }

  toggleCropChip(crop: string): void {
    this.selectedCrops.update((list) => (list.includes(crop) ? list.filter((c) => c !== crop) : [...list, crop]));
  }

  toggleFarmingTypeChip(ft: string): void {
    this.selectedFarmingTypes.update((list) => (list.includes(ft) ? list.filter((f) => f !== ft) : [...list, ft]));
  }

  onAttachmentPicked(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const files = input?.files;
    if (!files || files.length === 0) return;
    const names = Array.from(files).map((f) => f.name);
    this.attachedFiles.update((prev) => [...prev, ...names]);
    this.showToast(`Attached ${names.length} file(s).`);
  }

  removeAttachment(name: string): void {
    this.attachedFiles.update((prev) => prev.filter((n) => n !== name));
  }

  onVideoMediaPicked(event: Event, kind: 'thumb' | 'video'): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    if (kind === 'thumb') {
      this.createThumbnailName = file.name;
    } else {
      this.createVideoLink = file.name;
    }
    this.showToast(`Selected ${file.name}.`);
  }

  submitCreatePage(publishNow: boolean): void {
    const title = this.createTitle.trim();
    if (!title) {
      this.showToast('Please enter a title before continuing.');
      return;
    }
    const mode = this.createMode();
    const status: ContentStatus = publishNow ? 'Published' : 'Pending Review';
    const nextCode = `CNT-${String(this.contentItems().length + 1).padStart(3, '0')}`;
    const newItem: KnowledgeItem = {
      id: nextCode,
      contentCode: `${nextCode} · version 1`,
      title,
      subtitle:
        mode === 'Video'
          ? 'Video Guide'
          : mode === 'Training'
            ? 'Training Session'
            : mode === 'Announcement'
              ? 'Platform Notice'
              : 'Field Guide',
      type: mode,
      category: this.createCategory,
      subCategory: this.selectedCrops().join(', ') || 'Nilgiris',
      cropScope: this.selectedCrops().length > 0 ? 'Crop-specific' : 'Not crop-specific',
      language: this.createLanguage,
      author: 'Super Admin',
      reviewer: publishNow ? 'Super Admin' : '—',
      status,
      verified: publishNow,
      expertVerificationText: publishNow ? 'Expert Verified' : 'Pending Review',
      views: 0,
      bookmarks: 0,
      comments: 0,
      publishedAt: publishNow ? 'Today' : '—',
      updatedAt: 'Today',
      visibility: this.createVisibility,
      featured: false,
      season: 'Not configured',
      summary: this.createShortDesc.trim() || this.createFullDesc.trim() || 'Community farming resource.',
      articleBody: this.createFullDesc.trim() || this.createInstructions.trim() || this.createShortDesc.trim() || 'Community farming guidance.',
      benefits: ['Shared with TOHFA farming community', 'Follows organic certification guidelines'],
      tags: [...this.selectedCrops(), ...this.selectedFarmingTypes(), mode].filter(Boolean),
      videoSource: this.createVideoSource,
      videoUrl: this.createVideoLink.trim() || 'https://video.example.org/organic',
      videoDuration: mode === 'Video' ? '12 min 0 s' : '10 min 0 s',
      videoReady: true,
      versionHistory: [
        { timestamp: 'Just now', actor: 'Super Admin', label: publishNow ? 'Version 1: Published' : 'Version 1: Submitted for Review' },
      ],
    };

    this.contentItems.update((list) => [newItem, ...list]);
    this.showToast(`"${title}" ${publishNow ? 'published' : 'submitted for review'}.`);
    if (mode === 'Training') {
      this.activeTab.set('trainings');
      this.navigateTo('trainings');
    } else {
      this.navigateTo('knowledge_library');
    }
  }

  openEditContentModal(item: KnowledgeItem): void {
    this.editingContentId = item.id;
    this.newContentTitle = item.title;
    this.newContentType = item.type;
    this.newContentLanguage = item.language;
    this.newContentCategory = item.category;
    this.newContentStatus = item.status;
    this.newContentSummary = item.summary;
    this.addContentOpen.set(true);
  }

  submitNewContent(): void {
    const title = this.newContentTitle.trim();
    if (!title) {
      this.showToast('Please enter a content title.');
      return;
    }

    if (this.editingContentId) {
      const editId = this.editingContentId;
      this.contentItems.update((list) =>
        list.map((item) =>
          item.id === editId
            ? {
                ...item,
                title,
                type: this.newContentType,
                language: this.newContentLanguage,
                category: this.newContentCategory,
                status: this.newContentStatus,
                summary: this.newContentSummary.trim() || item.summary,
                versionHistory: [
                  { timestamp: 'Just now', actor: 'Super Admin', label: `Version ${item.versionHistory.length + 1}: Updated details` },
                  ...item.versionHistory,
                ],
              }
            : item
        )
      );
      this.addContentOpen.set(false);
      this.showToast(`Updated "${title}".`);
      return;
    }

    const newItem: KnowledgeItem = {
      id: `CNT-${String(this.contentItems().length + 1).padStart(3, '0')}`,
      contentCode: `CNT-${String(this.contentItems().length + 1).padStart(3, '0')} · version 1`,
      title,
      subtitle: this.newContentType === 'Video' ? 'Video Guide' : 'Community Guide',
      type: this.newContentType,
      category: this.newContentCategory,
      subCategory: 'Nilgiris',
      cropScope: 'Not crop-specific',
      language: this.newContentLanguage,
      author: 'Super Admin',
      reviewer: '—',
      status: this.newContentStatus,
      verified: this.newContentStatus === 'Published' || this.newContentStatus === 'Approved',
      expertVerificationText: 'Not required (not crop-specific)',
      views: 0,
      bookmarks: 0,
      comments: 0,
      publishedAt: 'Today',
      updatedAt: 'Today',
      visibility: 'Everyone',
      featured: false,
      season: 'Not configured',
      summary: this.newContentSummary.trim() || 'Newly added knowledge resource for TOHFA organic farmers.',
      articleBody: this.newContentSummary.trim() || 'Newly added knowledge resource for TOHFA organic farmers.',
      benefits: ['Practical field adoption guide', 'Verified for organic growers'],
      tags: ['Organic Farming', 'TOHFA Advisory'],
      videoSource: 'Link',
      videoUrl: 'https://video.example.org/organic',
      videoDuration: '10 min 0 s',
      videoReady: true,
      versionHistory: [{ timestamp: 'Just now', actor: 'Super Admin', label: 'Version 1: Created' }],
    };

    this.contentItems.update((list) => [newItem, ...list]);
    this.addContentOpen.set(false);
    this.showToast(`"${title}" added to Knowledge Library.`);
    if (this.currentView() !== 'knowledge_library') {
      this.navigateTo('knowledge_library');
    }
  }

  openCreateCommunityModal(): void {
    this.ccName = '';
    this.ccDesc = '';
    this.ccCategory = '';
    this.ccLanguage = '';
    this.ccRules = '';
    this.ccVisibility = '';
    this.ccMembership = '';
    this.ccPostPerm = '';
    this.ccDiscussPerm = '';
    this.ccCoverPhoto.set(null);
    this.navigateTo('create_community');
  }

  submitCreateCommunityPage(): void {
    const name = this.ccName.trim();
    if (!name) {
      this.showToast('Please enter a community name.');
      return;
    }

    const newComm: CommunityRecord = {
      id: `COM-${String(this.communities().length + 1).padStart(3, '0')}`,
      name,
      zone: this.ccCategory || 'Nilgiris',
      visibility: this.ccVisibility === 'Hidden' ? 'Hidden' : 'Discoverable',
      accessType: this.ccMembership === 'Invitation-only' ? 'Invitation-only' : 'Open',
      members: 1,
      createdAt: 'Today',
      createdBy: 'Super Admin',
      updatedAt: 'Today',
      status: 'Active',
      description: this.ccDesc.trim() || 'Regional organic farmer community created via TOHFA Admin Portal.',
    };

    this.communities.update((list) => [newComm, ...list]);
    this.showToast(`Community "${name}" created.`);
    this.navigateTo('communities');
  }

  openCreateGroupModal(): void {
    this.cgName = '';
    this.cgParentId = '';
    this.cgDesc = '';
    this.cgCategory = '';
    this.cgLanguage = '';
    this.cgFarmingType = '';
    this.cgCropInterest = '';
    this.cgZone = '';
    this.cgVisibility = '';
    this.cgMembership = '';
    this.cgWhoCanPost = '';
    this.cgWhoCanComment = '';
    this.cgMembersCanInvite = true;
    this.cgNotifyFarmers = false;
    this.cgCoverPhoto.set(null);
    this.selectedFarmerIds.set([]);
    this.farmerPickSearch.set('');
    this.farmerPickZone.set('');
    this.farmerPickType.set('');
    this.navigateTo('create_group');
  }

  onCoverPicked(event: Event, kind: 'community' | 'group'): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : null;
      if (!url) return;
      if (kind === 'community') this.ccCoverPhoto.set(url);
      if (kind === 'group') this.cgCoverPhoto.set(url);
      this.showToast(`Selected cover image ${file.name}.`);
    };
    reader.readAsDataURL(file);
  }

  toggleFarmerPick(id: string): void {
    this.selectedFarmerIds.update((list) => (list.includes(id) ? list.filter((f) => f !== id) : [...list, id]));
  }

  submitCreateGroupPage(): void {
    const name = this.cgName.trim();
    if (!name) {
      this.showToast('Please enter a group name.');
      return;
    }

    const parent = this.communities().find((c) => c.id === this.cgParentId) ?? this.communities()[0];
    const pickedCount = this.selectedFarmerIds().length;
    const newGroup: FarmerGroupRecord = {
      id: `GRP-${String(this.groups().length + 1).padStart(3, '0')}`,
      name,
      communityId: parent?.id ?? 'COM-001',
      communityName: parent?.name ?? 'Nilgiris Organic Growers',
      memberLabel: `${pickedCount || 1} farmers`,
      members: pickedCount || 1,
      status: 'Active',
      topic: this.cgDesc.trim() || 'Organic farming collaboration',
    };

    this.groups.update((list) => [newGroup, ...list]);
    this.showToast(`Group "${name}" created.`);
    this.navigateTo('groups');
  }

  submitNewCommunity(): void {
    const name = this.newCommName.trim();
    if (!name) {
      this.showToast('Please enter a community name.');
      return;
    }

    const newComm: CommunityRecord = {
      id: `COM-${String(this.communities().length + 1).padStart(3, '0')}`,
      name,
      zone: this.newCommZone,
      visibility: this.newCommVisibility,
      accessType: this.newCommAccess,
      members: 1,
      createdAt: 'Today',
      createdBy: 'Super Admin',
      updatedAt: 'Today',
      status: 'Active',
      description: 'Regional organic farmer community created via TOHFA Admin Portal.',
    };

    this.communities.update((list) => [newComm, ...list]);
    this.createCommOpen.set(false);
    this.showToast(`Community "${name}" created.`);
  }

  submitNewGroup(): void {
    const name = this.newGroupName.trim();
    if (!name) {
      this.showToast('Please enter a group name.');
      return;
    }

    const parent = this.communities().find((c) => c.id === this.newGroupCommId);
    const newGroup: FarmerGroupRecord = {
      id: `GRP-${String(this.groups().length + 1).padStart(3, '0')}`,
      name,
      communityId: this.newGroupCommId,
      communityName: parent?.name ?? 'Nilgiris Organic Growers',
      memberLabel: '1 farmer',
      members: 1,
      status: 'Active',
      topic: this.newGroupTopic.trim() || 'Organic farming collaboration',
    };

    this.groups.update((list) => [newGroup, ...list]);
    this.createGroupOpen.set(false);
    this.showToast(`Group "${name}" created.`);
  }

  showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      if (this.toastMessage() === msg) {
        this.toastMessage.set(null);
      }
    }, 3200);
  }
}
