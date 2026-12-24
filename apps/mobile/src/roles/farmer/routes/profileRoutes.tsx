import React from 'react';
import { AddCertificationScreen } from '../screens/certifications/AddCertificationScreen';
import { CertificationsScreen } from '../screens/certifications/CertificationsScreen';
import { CertificateDocumentScreen } from '../screens/certifications/CertificateDocumentScreen';
import { EditCertificationScreen } from '../screens/certifications/EditCertificationScreen';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
import { AnnouncementsScreen } from '../screens/notifications/AnnouncementsScreen';
import { AuditsScreen } from '../screens/audits/AuditsScreen';
import { AuditResultScreen } from '../screens/audits/AuditResultScreen';
import { ChangePasswordScreen } from '../screens/profile/ChangePasswordScreen';
import { AboutSupportScreen } from '../screens/profile/AboutSupportScreen';
import { CreateSupportTicketScreen } from '../screens/profile/CreateSupportTicketScreen';
import { SupportTicketsListScreen } from '../screens/profile/SupportTicketsListScreen';
import { SupportTicketDetailScreen } from '../screens/profile/SupportTicketDetailScreen';
import { AddTicketReplyScreen } from '../screens/profile/AddTicketReplyScreen';
import { PersonalDetailsScreen } from '../screens/profile/PersonalDetailsScreen';
import { FarmRatingsScreen } from '../screens/profile/FarmRatingsScreen';
import { stringParam } from './routeParams';
import type { FarmerRouteRenderer } from './types';

/**
 * The farmer's account screens: certifications, audits, notifications,
 * personal details, ratings, support and password. Settings and the FMB
 * Sketch -> Field Context -> Zones setup stay in App.tsx, whose source the
 * sign-out and farm-setup tests pin.
 */
export const renderProfileRoute: FarmerRouteRenderer = ({ screen, params, navigate, goBack, nav, selections }) => {
  const { selectedCertification, setSelectedCertification, setSelectedListing } = selections;
  switch (screen) {
    case 'Certifications':
      return (
        <CertificationsScreen
          onBack={goBack}
          onNavigateToAddCertification={() => navigate('AddCertification')}
          onNavigateToEditCertification={(certification) => {
            setSelectedCertification(certification);
            navigate('EditCertification');
          }}
          onNavigateToViewDocument={(url, title) => navigate('CertificateDocument', { url, title })}
        />
      );
    case 'CertificateDocument': {
      // Opened only from the Certifications card with a non-empty url; without
      // one this route renders nothing of its own (like EditCertification).
      const url = stringParam(params['url']);
      return url ? (
        <CertificateDocumentScreen url={url} title={stringParam(params['title'])} onClose={() => goBack('Certifications')} />
      ) : undefined;
    }
    case 'AddCertification':
      return (
        <AddCertificationScreen
          onSuccess={goBack}
          onCancel={goBack}
        />
      );
    case 'EditCertification':
      // With no certification picked this route renders nothing of its own,
      // and App.tsx falls through to MainTabs (as the old `&& selectedCertification` branch did).
      return selectedCertification ? (
        <EditCertificationScreen
          certification={selectedCertification}
          onCancel={() => navigate('Certifications')}
          // The screen has already saved / deleted through the API; the list reloads on mount.
          onSaved={() => navigate('Certifications')}
          onDeleted={() => navigate('Certifications')}
        />
      ) : undefined;
    case 'PersonalDetails':
      return (
        <PersonalDetailsScreen
          onBack={goBack}
          startEditing={params['startEditing'] === true}
        />
      );
    case 'Notifications':
      return (
        <NotificationsScreen
          onBack={goBack}
          onOpenAnnouncements={() => navigate('Announcements')}
          onOpenTarget={(target) => {
            switch (target.screen) {
              case 'CounterOffer':
                // Only the id is known here; CounterOfferScreen resolves the real
                // listing from the farmer's own listings (no GET /listings/{id}).
                setSelectedListing(null);
                navigate('CounterOffer', target.params);
                return;
              case 'MainTabs':
                nav.setCurrentTab(target.tab);
                navigate('MainTabs');
                return;
              case 'ApplicationStatus':
                navigate('ApplicationStatus', target.params);
                return;
              default:
                navigate(target.screen);
            }
          }}
        />
      );
    case 'Announcements':
      return <AnnouncementsScreen onBack={goBack} />;
    case 'AuditResult':
      return (
        <AuditResultScreen
          onBack={goBack}
          auditId={typeof params['auditId'] === 'string' ? params['auditId'] : undefined}
        />
      );
    case 'Audits':
      return (
        <AuditsScreen
          onBack={goBack}
          onNavigateToResult={(auditId) => navigate('AuditResult', { auditId })}
        />
      );
    case 'FarmRatings':
      return <FarmRatingsScreen onNavigateBack={goBack} />;
    case 'AboutSupport':
      return (
        <AboutSupportScreen
          onBack={goBack}
          onNavigateToCreateTicket={() => navigate('CreateSupportTicket')}
          onNavigateToTickets={() => navigate('SupportTickets')}
        />
      );
    case 'CreateSupportTicket':
      return (
        <CreateSupportTicketScreen
          onBack={() => goBack('AboutSupport')}
          onTicketCreated={(ticketId) => navigate('SupportTicketDetail', { ticketId })}
        />
      );
    case 'SupportTickets':
      return (
        <SupportTicketsListScreen
          onBack={() => goBack('AboutSupport')}
          onSelectTicket={(ticketId) => navigate('SupportTicketDetail', { ticketId })}
          onNavigateToCreateTicket={() => navigate('CreateSupportTicket')}
        />
      );
    case 'SupportTicketDetail':
      return (
        <SupportTicketDetailScreen
          ticketId={stringParam(params['ticketId']) ?? ''}
          onBack={() => goBack('SupportTickets')}
          onNavigateToReply={(ticketId) => navigate('AddSupportTicketReply', { ticketId })}
        />
      );
    case 'AddSupportTicketReply':
      return (
        <AddTicketReplyScreen
          ticketId={stringParam(params['ticketId']) ?? ''}
          onBack={goBack}
          onViewTicketDetails={(ticketId) => navigate('SupportTicketDetail', { ticketId })}
          onCloseSuccess={() => navigate('SupportTickets')}
        />
      );
    case 'ChangePassword':
      return <ChangePasswordScreen onBack={goBack} onSuccess={() => navigate('PasswordChangedSuccess')} />;
    default:
      return undefined;
  }
};
