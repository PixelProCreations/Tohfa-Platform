import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export type DisputeStatus = 'Under Review' | 'Awaiting TOHFA' | 'Open' | 'Resolved' | 'Awaiting Farmer';
export type DisputeScreen = 'list' | 'detail' | 'timeline' | 'resolution';
export type TimelineFilter = 'all' | 'notes' | 'evidence' | 'status';

export interface DisputeAttachment {
  id: string;
  title: string;
  kind: 'Document' | 'Image';
  date: string;
  by: string;
}

export interface DisputeNote {
  id: string;
  text: string;
  author: string;
  at: string;
  visibility: 'Internal only' | 'Visible to Farmer & TOHFA' | 'TOHFA Team Only';
}

export interface DisputeTimelineEvent {
  id: string;
  kind: 'status' | 'evidence' | 'notes';
  icon: string;
  title: string;
  description: string;
  actor: string;
  at: string;
  attachmentName?: string;
}

export interface DisputeRecord {
  id: string;
  subject: string;
  raisedBy: string;
  farmerId: string;
  farmName: string;
  location: string;
  otherParty: string;
  teamShort: string;
  representative: string;
  category: 'Payment & Payout' | 'Purchase & Collection' | 'Quality & Grading' | 'Market & Pricing' | 'Returns & Refunds';
  status: DisputeStatus;
  createdDate: string;
  lastUpdated: string;
  lastActivity: string;
  assignedTo: string;
  incidentDate: string;
  reference: string;
  expectedOutcome: string;
  description: string;
  attachments: DisputeAttachment[];
  notes: DisputeNote[];
  timeline: DisputeTimelineEvent[];
}

function seedDisputes(): DisputeRecord[] {
  return [
    {
      id: 'DIS-2026-0042',
      subject: 'Farmer rating question',
      raisedBy: 'Ramesh Kumar',
      farmerId: 'FMR-00124',
      farmName: 'Ramesh Organic Farm',
      location: 'Coonoor',
      otherParty: 'Procurement Team (TOHFA)',
      teamShort: 'Procurement Team',
      representative: 'Anitha R',
      category: 'Payment & Payout',
      status: 'Under Review',
      createdDate: '08 Oct 2026',
      lastUpdated: '09 Oct 2026',
      lastActivity: '09 Oct 2026, 10:30',
      assignedTo: 'Suresh Kumar',
      incidentDate: '06 Oct 2026',
      reference: 'Purchase Order PO-2026-00124',
      expectedOutcome: 'A clear explanation of the difference, and correction if it was a mistake.',
      description: 'The payment for the carrot batch delivered on 6 October was lower than the accepted price and I was not told why.',
      attachments: [
        { id: 'att-1', title: 'Payment statement', kind: 'Document', date: '08 Oct 2026', by: 'Ramesh Kumar' },
        { id: 'att-2', title: 'Carrot batch photo', kind: 'Image', date: '08 Oct 2026', by: 'Ramesh Kumar' },
      ],
      notes: [
        {
          id: 'note-1',
          text: 'Spoke to the farmer. The accepted price matches the purchase order; the difference needs a TOHFA explanation.',
          author: 'Suresh Kumar',
          at: '09 Oct 2026, 10:30',
          visibility: 'Internal only',
        },
      ],
      timeline: [
        {
          id: 'tl-1',
          kind: 'status',
          icon: 'adjust',
          title: 'Dispute submitted',
          description: 'Ramesh Kumar submitted a dispute about a payment.',
          actor: 'Ramesh Kumar',
          at: '08 Oct 2026, 09:12',
        },
        {
          id: 'tl-2',
          kind: 'evidence',
          icon: 'attach_file',
          title: 'Evidence added',
          description: 'Payment statement was attached.',
          actor: 'Ramesh Kumar',
          at: '08 Oct 2026, 09:14',
          attachmentName: 'Payment statement',
        },
        {
          id: 'tl-3',
          kind: 'evidence',
          icon: 'attach_file',
          title: 'Evidence added',
          description: 'Carrot batch photo was attached.',
          actor: 'Ramesh Kumar',
          at: '08 Oct 2026, 09:15',
          attachmentName: 'Carrot batch photo',
        },
        {
          id: 'tl-4',
          kind: 'status',
          icon: 'sync_alt',
          title: 'Status changed to Under Review',
          description: 'The Farmer Admin started reviewing the dispute.',
          actor: 'Suresh Kumar',
          at: '09 Oct 2026, 10:05',
        },
        {
          id: 'tl-5',
          kind: 'notes',
          icon: 'description',
          title: 'Mediation note added',
          description: 'Mediation note recorded (internal).',
          actor: 'Suresh Kumar',
          at: '09 Oct 2026, 10:30',
        },
      ],
    },
    {
      id: 'DIS-2026-0043',
      subject: 'Payment delay for accepted produce',
      raisedBy: 'Meena',
      farmerId: 'FMR-00118',
      farmName: 'Meena Hillside Farm',
      location: 'Ooty',
      otherParty: 'Procurement Team (TOHFA)',
      teamShort: 'Procurement Team',
      representative: 'Anitha R',
      category: 'Payment & Payout',
      status: 'Awaiting TOHFA',
      createdDate: '13 Oct 2026',
      lastUpdated: '13 Oct 2026',
      lastActivity: '13 Oct 2026, 14:15',
      assignedTo: 'Suresh Kumar',
      incidentDate: '10 Oct 2026',
      reference: 'Purchase Order PO-2026-00119',
      expectedOutcome: 'Release pending settlement to farmer bank account.',
      description: 'Accepted tomato batch settlement is pending beyond 72 hours after QC sign-off.',
      attachments: [{ id: 'att-3', title: 'Delivery receipt', kind: 'Document', date: '13 Oct 2026', by: 'Meena' }],
      notes: [
        {
          id: 'note-2',
          text: 'Escalated batch settlement verification to TOHFA finance team.',
          author: 'Suresh Kumar',
          at: '13 Oct 2026, 14:15',
          visibility: 'Internal only',
        },
      ],
      timeline: [
        { id: 'tl-6', kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: 'Meena submitted a payment delay dispute.', actor: 'Meena', at: '13 Oct 2026, 10:10' },
        { id: 'tl-7', kind: 'status', icon: 'sync_alt', title: 'Status changed to Awaiting TOHFA', description: 'Awaiting confirmation from TOHFA Procurement Team.', actor: 'Suresh Kumar', at: '13 Oct 2026, 14:15' },
      ],
    },
    {
      id: 'DIS-2026-0044',
      subject: 'Collection delay at the Ooty centre',
      raisedBy: 'Kumar',
      farmerId: 'FMR-00095',
      farmName: 'Kumar Valley Acres',
      location: 'Ooty',
      otherParty: 'Collection Team (TOHFA)',
      teamShort: 'Collection Team',
      representative: 'Karthik M',
      category: 'Purchase & Collection',
      status: 'Open',
      createdDate: '12 Oct 2026',
      lastUpdated: '12 Oct 2026',
      lastActivity: '12 Oct 2026, 16:40',
      assignedTo: 'Suresh Kumar',
      incidentDate: '11 Oct 2026',
      reference: 'Dispatch Slot COL-2026-0088',
      expectedOutcome: 'Priority pickup window and transport waiver.',
      description: 'Collection vehicle arrived 4 hours past scheduled slot at Ooty centre, affecting freshness.',
      attachments: [],
      notes: [],
      timeline: [
        { id: 'tl-8', kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: 'Kumar raised a collection delay concern.', actor: 'Kumar', at: '12 Oct 2026, 16:40' },
      ],
    },
    {
      id: 'DIS-2026-0045',
      subject: 'Quality grading mismatch for delivered produce',
      raisedBy: 'Suresh',
      farmerId: 'FMR-00102',
      farmName: 'Green Crest Orchards',
      location: 'Kotagiri',
      otherParty: 'Quality & Grading Team (TOHFA)',
      teamShort: 'Quality & Grading Team',
      representative: 'Divya S',
      category: 'Quality & Grading',
      status: 'Resolved',
      createdDate: '10 Oct 2026',
      lastUpdated: '11 Oct 2026',
      lastActivity: '11 Oct 2026, 11:20',
      assignedTo: 'Suresh Kumar',
      incidentDate: '09 Oct 2026',
      reference: 'QC Inspection QC-2026-0041',
      expectedOutcome: 'Restore Grade 1 classification after re-check.',
      description: 'Cabbage crate lot was marked Grade 2 during initial intake despite meeting Grade 1 size and weight norms.',
      attachments: [{ id: 'att-4', title: 'Re-inspection sheet', kind: 'Document', date: '11 Oct 2026', by: 'Divya S' }],
      notes: [
        {
          id: 'note-3',
          text: 'Re-inspection verified Grade 1 quality; rate adjusted in payout run.',
          author: 'Suresh Kumar',
          at: '11 Oct 2026, 11:20',
          visibility: 'Visible to Farmer & TOHFA',
        },
      ],
      timeline: [
        { id: 'tl-9', kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: 'Suresh raised a grading review request.', actor: 'Suresh', at: '10 Oct 2026, 09:30' },
        { id: 'tl-10', kind: 'status', icon: 'check_circle', title: 'Dispute Resolved', description: 'Grade 1 rate applied after secondary inspection.', actor: 'Suresh Kumar', at: '11 Oct 2026, 11:20' },
      ],
    },
    {
      id: 'DIS-2026-0046',
      subject: 'Price variation for recent purchase',
      raisedBy: 'Anand',
      farmerId: 'FMR-00131',
      farmName: 'Anand Nilgiri Produce',
      location: 'Coonoor',
      otherParty: 'Pricing Team (TOHFA)',
      teamShort: 'Pricing Team',
      representative: 'Raghav P',
      category: 'Market & Pricing',
      status: 'Under Review',
      createdDate: '09 Oct 2026',
      lastUpdated: '10 Oct 2026',
      lastActivity: '10 Oct 2026, 15:00',
      assignedTo: 'Suresh Kumar',
      incidentDate: '08 Oct 2026',
      reference: 'Purchase Order PO-2026-00105',
      expectedOutcome: 'Confirm fair price ceiling locked at listing acceptance.',
      description: 'Applied settlement price per kg differed by ₹4/kg from confirmed listing acceptance quote.',
      attachments: [],
      notes: [],
      timeline: [
        { id: 'tl-11', kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: 'Anand reported a rate variance on PO-2026-00105.', actor: 'Anand', at: '09 Oct 2026, 12:15' },
        { id: 'tl-12', kind: 'status', icon: 'sync_alt', title: 'Status changed to Under Review', description: 'Assigned to Pricing Team for fair-price ceiling log check.', actor: 'Suresh Kumar', at: '10 Oct 2026, 15:00' },
      ],
    },
    {
      id: 'DIS-2026-0047',
      subject: 'Refund request for rejected produce',
      raisedBy: 'Revathi',
      farmerId: 'FMR-00142',
      farmName: 'Revathi Botanicals',
      location: 'Gudalur',
      otherParty: 'Procurement Team (TOHFA)',
      teamShort: 'Procurement Team',
      representative: 'Anitha R',
      category: 'Returns & Refunds',
      status: 'Awaiting Farmer',
      createdDate: '08 Oct 2026',
      lastUpdated: '09 Oct 2026',
      lastActivity: '09 Oct 2026, 17:10',
      assignedTo: 'Suresh Kumar',
      incidentDate: '07 Oct 2026',
      reference: 'Return Note RET-2026-0018',
      expectedOutcome: 'Partial credit adjustment for undamaged portion.',
      description: '25 kg out of 80 kg beans lot rejected; requesting return transit breakdown.',
      attachments: [],
      notes: [],
      timeline: [
        { id: 'tl-13', kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: 'Revathi requested breakdown on rejected crates.', actor: 'Revathi', at: '08 Oct 2026, 14:20' },
        { id: 'tl-14', kind: 'status', icon: 'mail', title: 'Information requested from Farmer', description: 'Requested crate tag photos from Revathi.', actor: 'Suresh Kumar', at: '09 Oct 2026, 17:10' },
      ],
    },
  ];
}

@Component({
  selector: 'tohfa-disputes-mediation',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1d2420);
      }
      .fade-in { animation: fadeIn 0.16s ease-out; }
      @keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }

      .page-top-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        margin-bottom: 14px;
        flex-wrap: wrap;
      }
      .header-left {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .back-tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
      }
      .back-tile:hover {
        background: #fbeede;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-brown, #8a4e15);
      }
      .page-icon-badge {
        width: 42px;
        height: 42px;
        border-radius: 11px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .page-title {
        margin: 0;
        font-size: 22px;
        font-weight: 800;
        line-height: 1.2;
      }
      .title-sub-row {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 3px;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 600;
      }
      .header-right {
        display: flex;
        align-items: center;
        gap: 10px;
        position: relative;
      }
      .btn-primary-orange {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 9px 18px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .btn-primary-orange:hover { background: var(--tohfa-amber-hover, #c97420); }
      .btn-outline {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 8px 15px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .btn-outline:hover { background: #faf7f0; border-color: var(--tohfa-amber, #e48932); }
      .btn-outline .material-symbols-outlined,
      .btn-primary-orange .material-symbols-outlined { font-size: 17px; }

      .more-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 6px);
        z-index: 20;
        min-width: 190px;
        padding: 6px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        box-shadow: var(--shadow-card, 0 8px 20px rgba(0,0,0,0.08));
        display: flex;
        flex-direction: column;
      }
      .more-menu button {
        border: none;
        background: transparent;
        text-align: left;
        padding: 8px 12px;
        border-radius: 7px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
      }
      .more-menu button:hover { background: #fbeede; }

      /* KPI tiles */
      .dispute-kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: 14px;
      }
      .dkpi {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 14px 16px;
        border-radius: var(--r-card, 14px);
        border: 1px solid var(--tohfa-border, #e4e0d3);
      }
      .dkpi-ico {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }
      .dkpi-label { display: block; font-size: 12px; font-weight: 700; }
      .dkpi-val { display: block; font-size: 20px; font-weight: 800; margin-top: 2px; }
      .dkpi-total { background: #fbeede; border-color: #f6d9b3; }
      .dkpi-total .dkpi-ico, .dkpi-total .dkpi-val { color: #b76414; }
      .dkpi-review { background: #e4edf5; border-color: #cddfeb; }
      .dkpi-review .dkpi-ico, .dkpi-review .dkpi-val { color: #2c6fb0; }
      .dkpi-awaiting { background: #fdf3dc; border-color: #f4dfb0; }
      .dkpi-awaiting .dkpi-ico, .dkpi-awaiting .dkpi-val { color: #c98a02; }
      .dkpi-open { background: #e6f5ed; border-color: #c8e9d6; }
      .dkpi-open .dkpi-ico, .dkpi-open .dkpi-val { color: #1e8e5a; }

      /* Filters & inputs */
      .filter-card {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 14px 16px;
        margin-bottom: 12px;
      }
      .search-wrap { position: relative; width: 100%; }
      .search-ico {
        position: absolute;
        left: 12px;
        top: 50%;
        transform: translateY(-50%);
        color: var(--tohfa-muted, #9aa294);
        font-size: 18px;
        pointer-events: none;
      }
      .text-inp {
        width: 100%;
        padding: 9px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        background: #ffffff;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        box-sizing: border-box;
      }
      .search-wrap .text-inp { padding-left: 36px; }
      .filter-row {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr)) auto auto;
        gap: 10px;
        align-items: center;
      }
      .count-line {
        margin: 0 0 10px 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Table */
      .table-card-full {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        overflow: hidden;
      }
      .table-responsive { overflow-x: auto; }
      .cust-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }
      .cust-table thead th {
        text-align: left;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        background: #faf3eb;
        color: #695b4c;
        padding: 12px 14px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        white-space: nowrap;
      }
      .cust-table thead th.text-right,
      .cust-table tbody td.text-right { text-align: right; }
      .cust-table tbody td {
        padding: 12px 14px;
        border-bottom: 1px solid #f0eee4;
        vertical-align: middle;
        white-space: nowrap;
      }
      .cust-table tbody tr:last-child td { border-bottom: none; }
      .clickable-row { cursor: pointer; }
      .clickable-row:hover { background: #faf8f2; }
      .id-link { color: #2c6fb0; font-weight: 700; }
      .cell-bold { font-weight: 700; }
      .cell-muted { color: var(--tohfa-slate, #5c6b63); font-size: 12px; }

      .pill {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
      }
      .dcat-pay { background: #fbeede; color: #8a4e15; }
      .dcat-pur { background: #e4edf5; color: #2c6fb0; }
      .dcat-qual { background: #f0e9fb; color: #6b4fa0; }
      .dcat-mkt { background: #fdf3dc; color: #c98a02; }
      .dcat-ret { background: #e6f5ed; color: #1e8e5a; }
      .dstat-review { background: #e4edf5; color: #2c6fb0; }
      .dstat-awaiting { background: #fdf3dc; color: #c98a02; }
      .dstat-open { background: #e6f5ed; color: #1e8e5a; }
      .dstat-resolved { background: #e6f5ed; color: #1e8e5a; }
      .dstat-farmer { background: #f0eee4; color: #5c6b63; }

      .view-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border: none;
        background: transparent;
        color: #b76414;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        padding: 4px 8px;
        border-radius: 6px;
      }
      .view-link:hover { background: #fbeede; }
      .view-link .material-symbols-outlined { font-size: 16px; }

      .pag-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        border-top: 1px solid #f0eee4;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }
      .page-btns { display: flex; gap: 6px; }
      .pg-btn {
        min-width: 30px;
        height: 30px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        font-weight: 700;
        cursor: pointer;
      }
      .pg-btn.active {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }
      .pg-btn:disabled { opacity: 0.45; cursor: not-allowed; }

      /* Cards with tinted header */
      .detail-cols {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        align-items: start;
      }
      .col-stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
      }
      .ecard {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        background: #ffffff;
        overflow: hidden;
      }
      .ecard-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 11px 16px;
        background: #fbeede;
        font-size: 13.5px;
        font-weight: 700;
        color: #8a4e15;
      }
      .ecard-head .material-symbols-outlined { font-size: 18px; }
      .ecard-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }

      .kv-list { display: flex; flex-direction: column; gap: 8px; }
      .kv-row {
        display: grid;
        grid-template-columns: minmax(120px, 0.9fr) minmax(0, 1.4fr);
        gap: 10px;
        align-items: center;
        font-size: 12.5px;
      }
      .kv-k { color: var(--tohfa-slate, #5c6b63); font-weight: 500; }
      .kv-v { font-weight: 700; color: var(--tohfa-ink, #1d2420); }
      .kv-link { color: #2c6fb0; font-weight: 700; }
      .desc-box {
        padding: 12px 14px;
        border-radius: 9px;
        background: #faf7f0;
        border: 1px solid #f0eee4;
        font-size: 12.5px;
        line-height: 1.5;
      }
      .info-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 9px 12px;
        border-radius: 9px;
        background: #e4edf5;
        color: #2c6fb0;
        font-size: 11.5px;
        font-weight: 600;
        margin-top: 4px;
      }
      .attach-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid #f0eee4;
        border-radius: 10px;
      }
      .attach-lead { display: flex; align-items: center; gap: 10px; }
      .attach-ico {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        background: #fbeede;
        color: #b76414;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .attach-sub { font-size: 11px; color: var(--tohfa-slate, #5c6b63); }
      .note-box {
        padding: 12px 14px;
        border: 1px solid #f0eee4;
        border-radius: 10px;
        background: #fcfbf7;
        font-size: 12.5px;
        line-height: 1.5;
      }
      .note-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
        margin-top: 8px;
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 600;
      }
      .internal-pill {
        padding: 2px 8px;
        border-radius: 999px;
        background: #e4edf5;
        color: #2c6fb0;
        font-size: 10.5px;
        font-weight: 700;
      }
      .action-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 12px;
        padding: 14px 18px;
        margin-top: 14px;
      }
      .action-bar-left {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
      }
      .actions-lbl {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 13px;
        font-weight: 800;
        color: #b76414;
        margin-right: 4px;
      }

      /* Timeline */
      .tl-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
      .tl-tab {
        padding: 8px 16px;
        border-radius: 10px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .tl-tab.active {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }
      .tl-cols {
        display: grid;
        grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
        gap: 14px;
        align-items: start;
      }
      .tl-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .tl-item {
        display: flex;
        gap: 12px;
        position: relative;
      }
      .tl-item:not(:last-child)::after {
        content: '';
        position: absolute;
        left: 16px;
        top: 36px;
        bottom: -14px;
        width: 2px;
        background: #f0eee4;
      }
      .tl-dot {
        width: 34px;
        height: 34px;
        border-radius: 999px;
        background: #fbeede;
        border: 1px solid #f6d9b3;
        color: #b76414;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }
      .tl-dot .material-symbols-outlined { font-size: 17px; }
      .tl-body { flex: 1; min-width: 0; }
      .tl-title { font-size: 13.5px; font-weight: 700; color: #b76414; }
      .tl-desc { margin: 3px 0; font-size: 12.5px; }
      .tl-meta { font-size: 11px; color: var(--tohfa-slate, #5c6b63); }
      .tl-attach-card {
        margin-top: 8px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border: 1px solid #f0eee4;
        border-radius: 10px;
        background: #fcfbf7;
      }

      /* Resolution */
      .res-cols {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
        gap: 14px;
        align-items: start;
      }
      .form-stack { display: flex; flex-direction: column; gap: 14px; }
      .form-lbl { display: block; font-size: 12.5px; font-weight: 700; margin-bottom: 6px; }
      .req-star { color: #b3261e; }
      .approval-hint { margin: 4px 0 0; font-size: 11px; font-weight: 700; color: #b76414; }
      textarea.text-inp { min-height: 92px; resize: vertical; }
      .dropzone {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        width: 100%;
        padding: 16px;
        border: 1.5px dashed var(--tohfa-amber-border, #e4a969);
        border-radius: 10px;
        background: #fcfbf7;
        color: #b76414;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .dropzone-sub { font-size: 11px; font-weight: 500; color: var(--tohfa-slate, #5c6b63); }
      .form-footer-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 4px; }
      .form-footer-btns button { justify-content: center; }

      /* Modals */
      .modal-tint-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 18px;
        margin: -22px -22px 16px -22px;
        background: #fbeede;
        border-bottom: 1px solid #f6d9b3;
        border-radius: 14px 14px 0 0;
      }
      .modal-head-lead { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 800; }
      .modal-head-ico {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .modal-close-x {
        border: none;
        background: transparent;
        font-size: 20px;
        cursor: pointer;
        color: var(--tohfa-ink, #1d2420);
      }
      .modal-plain-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;
      }
      .modal-plain-head h2 { margin: 0; font-size: 17px; font-weight: 800; }
      .char-count { text-align: right; font-size: 11px; color: var(--tohfa-muted, #9aa294); margin-top: 4px; }
      .modal-two-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
      .modal-two-btns button { justify-content: center; }
      .summary-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .summary-lbl { display: block; font-size: 11px; color: var(--tohfa-slate, #5c6b63); margin-bottom: 2px; }
      .summary-val { font-size: 12.5px; font-weight: 700; }

      @media (max-width: 1100px) {
        .dispute-kpis { grid-template-columns: repeat(2, 1fr); }
        .filter-row { grid-template-columns: repeat(2, 1fr); }
        .detail-cols, .tl-cols, .res-cols { grid-template-columns: 1fr; }
      }
    `,
  ],
  template: `
    <!-- ==================== 1. DISPUTES & MEDIATION LIST ==================== -->
    <ng-container *ngIf="screen() === 'list'">
      <div class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <button type="button" class="back-tile" aria-label="Back" title="Back" (click)="backClick.emit()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">balance</span>
            </div>
            <h1 class="page-title">Disputes &amp; Mediation</h1>
          </div>
          <div class="header-right">
            <button type="button" class="btn-outline" (click)="exportCsv()">
              <span class="material-symbols-outlined" aria-hidden="true">download</span>
              <span>Export</span>
            </button>
            <button type="button" class="btn-primary-orange" (click)="openCreateDispute()">
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              <span>Create Dispute</span>
            </button>
          </div>
        </header>

        <div class="dispute-kpis">
          <div class="dkpi dkpi-total">
            <span class="dkpi-ico"><span class="material-symbols-outlined" aria-hidden="true">groups</span></span>
            <div>
              <span class="dkpi-label">Total Disputes</span>
              <span class="dkpi-val">{{ kpis().total }}</span>
            </div>
          </div>
          <div class="dkpi dkpi-review">
            <span class="dkpi-ico"><span class="material-symbols-outlined" aria-hidden="true">hourglass_top</span></span>
            <div>
              <span class="dkpi-label">Under Review</span>
              <span class="dkpi-val">{{ kpis().underReview }}</span>
            </div>
          </div>
          <div class="dkpi dkpi-awaiting">
            <span class="dkpi-ico"><span class="material-symbols-outlined" aria-hidden="true">account_balance</span></span>
            <div>
              <span class="dkpi-label">Awaiting TOHFA</span>
              <span class="dkpi-val">{{ kpis().awaitingTohfa }}</span>
            </div>
          </div>
          <div class="dkpi dkpi-open">
            <span class="dkpi-ico"><span class="material-symbols-outlined" aria-hidden="true">warning</span></span>
            <div>
              <span class="dkpi-label">Open</span>
              <span class="dkpi-val">{{ kpis().open }}</span>
            </div>
          </div>
        </div>

        <div class="tohfa-card filter-card">
          <div class="search-wrap">
            <span class="material-symbols-outlined search-ico" aria-hidden="true">search</span>
            <input type="text" class="text-inp" placeholder="Dispute ID, farmer name, or keyword"
              [ngModel]="search()" (ngModelChange)="search.set($event); page.set(1)" />
          </div>
          <div class="filter-row">
            <select class="text-inp" [ngModel]="statusFilter()" (ngModelChange)="statusFilter.set($event); page.set(1)">
              <option value="">All Statuses</option>
              <option value="Under Review">Under Review</option>
              <option value="Awaiting TOHFA">Awaiting TOHFA</option>
              <option value="Open">Open</option>
              <option value="Resolved">Resolved</option>
              <option value="Awaiting Farmer">Awaiting Farmer</option>
            </select>
            <select class="text-inp" [ngModel]="categoryFilter()" (ngModelChange)="categoryFilter.set($event); page.set(1)">
              <option value="">All Categories</option>
              <option value="Payment & Payout">Payment &amp; Payout</option>
              <option value="Purchase & Collection">Purchase &amp; Collection</option>
              <option value="Quality & Grading">Quality &amp; Grading</option>
              <option value="Market & Pricing">Market &amp; Pricing</option>
              <option value="Returns & Refunds">Returns &amp; Refunds</option>
            </select>
            <select class="text-inp" [ngModel]="dateFilter()" (ngModelChange)="dateFilter.set($event); page.set(1)">
              <option value="">All Dates</option>
              <option value="Oct 2026">Oct 2026</option>
            </select>
            <select class="text-inp" [ngModel]="teamFilter()" (ngModelChange)="teamFilter.set($event); page.set(1)">
              <option value="">All Teams</option>
              <option value="Procurement Team (TOHFA)">Procurement Team (TOHFA)</option>
              <option value="Collection Team (TOHFA)">Collection Team (TOHFA)</option>
              <option value="Quality & Grading Team (TOHFA)">Quality &amp; Grading Team (TOHFA)</option>
              <option value="Pricing Team (TOHFA)">Pricing Team (TOHFA)</option>
            </select>
            <button type="button" class="btn-primary-orange" (click)="applyFilters()">
              <span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>
              <span>Apply Filters</span>
            </button>
            <button type="button" class="btn-outline" (click)="resetFilters()">Reset</button>
          </div>
        </div>

        <p class="count-line">Showing {{ pageStart() }} - {{ pageEnd() }} of {{ filtered().length }} disputes</p>

        <div class="table-card-full">
          <div class="table-responsive">
            <table class="cust-table">
              <thead>
                <tr>
                  <th>DISPUTE ID</th>
                  <th>DISPUTE SUBJECT</th>
                  <th>RAISED BY</th>
                  <th>OTHER PARTY / TEAM</th>
                  <th>CATEGORY</th>
                  <th>STATUS</th>
                  <th>CREATED DATE</th>
                  <th>LAST ACTIVITY</th>
                  <th class="text-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let d of paged()" class="clickable-row" (click)="openDetail(d)">
                  <td><span class="id-link">{{ d.id }}</span></td>
                  <td class="cell-bold" style="white-space: normal; min-width: 190px;">{{ d.subject }}</td>
                  <td>{{ d.raisedBy }}</td>
                  <td style="white-space: normal; min-width: 150px;">{{ d.otherParty }}</td>
                  <td><span class="pill" [ngClass]="catClass(d.category)">{{ d.category }}</span></td>
                  <td><span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span></td>
                  <td class="cell-muted">{{ d.createdDate }}</td>
                  <td class="cell-muted">{{ d.lastActivity }}</td>
                  <td class="text-right" (click)="$event.stopPropagation()">
                    <button type="button" class="view-link" (click)="openDetail(d)">
                      <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      <span>View Details</span>
                    </button>
                  </td>
                </tr>
                <tr *ngIf="paged().length === 0">
                  <td colspan="9" style="text-align: center; padding: 24px; color: var(--tohfa-slate);">No disputes match these filters.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="pag-bar">
            <span>Showing {{ pageStart() }} - {{ pageEnd() }} of {{ filtered().length }} disputes</span>
            <div class="page-btns">
              <button type="button" class="pg-btn" [disabled]="page() === 1" (click)="page.set(page() - 1)">‹</button>
              <button type="button" *ngFor="let p of pages()" class="pg-btn" [class.active]="page() === p" (click)="page.set(p)">{{ p }}</button>
              <button type="button" class="pg-btn" [disabled]="page() === totalPages()" (click)="page.set(page() + 1)">›</button>
            </div>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ==================== 2. DISPUTE DETAIL ==================== -->
    <ng-container *ngIf="screen() === 'detail' && activeDispute() as d">
      <div class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <button type="button" class="back-tile" aria-label="Back to Disputes" title="Back to Disputes" (click)="screen.set('list')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge"><span class="material-symbols-outlined" aria-hidden="true">balance</span></div>
            <div>
              <h1 class="page-title">Dispute Detail</h1>
              <div class="title-sub-row">
                <span>{{ d.id }}</span>
                <span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span>
              </div>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-outline" (click)="screen.set('list')">Back to Disputes</button>
            <button type="button" class="btn-outline" (click)="moreOpen.set(!moreOpen())">
              <span>More Actions</span>
              <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            <div class="more-menu" *ngIf="moreOpen()">
              <button type="button" (click)="moreOpen.set(false); screen.set('timeline')">View Timeline</button>
              <button type="button" (click)="moreOpen.set(false); openAddNote()">Add Mediation Note</button>
              <button type="button" (click)="moreOpen.set(false); openRequestInfo()">Request Information</button>
              <button type="button" (click)="moreOpen.set(false); openResolution()">Resolve Dispute</button>
            </div>
          </div>
        </header>

        <div class="detail-cols">
          <div class="col-stack">
            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">description</span>Dispute Overview</div>
              <div class="ecard-body kv-list">
                <div class="kv-row"><span class="kv-k">Dispute ID</span><span class="kv-v">: {{ d.id }}</span></div>
                <div class="kv-row"><span class="kv-k">Subject</span><span class="kv-v">: {{ d.subject }}</span></div>
                <div class="kv-row"><span class="kv-k">Title</span><span class="kv-v">: {{ d.subject }}</span></div>
                <div class="kv-row"><span class="kv-k">Category</span><span class="kv-v">: {{ d.category }}</span></div>
                <div class="kv-row"><span class="kv-k">Status</span><span class="kv-v">: <span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span></span></div>
                <div class="kv-row"><span class="kv-k">Created Date</span><span class="kv-v">: {{ d.createdDate }}</span></div>
                <div class="kv-row"><span class="kv-k">Last Updated</span><span class="kv-v">: {{ d.lastUpdated }}</span></div>
                <div class="kv-row"><span class="kv-k">Assigned To</span><span class="kv-v">: {{ d.assignedTo }}</span></div>
              </div>
            </section>

            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">person</span>Farmer</div>
              <div class="ecard-body kv-list">
                <div class="kv-row"><span class="kv-k">Farmer Name</span><span class="kv-v">: {{ d.raisedBy }}</span></div>
                <div class="kv-row"><span class="kv-k">Farmer ID</span><span class="kv-v">: {{ d.farmerId }}</span></div>
                <div class="kv-row"><span class="kv-k">Farm Name</span><span class="kv-v">: {{ d.farmName }}</span></div>
                <div class="kv-row"><span class="kv-k">Location</span><span class="kv-v">: {{ d.location }}</span></div>
              </div>
            </section>

            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">account_balance</span>TOHFA</div>
              <div class="ecard-body">
                <div class="kv-list">
                  <div class="kv-row"><span class="kv-k">Team</span><span class="kv-v">: {{ d.teamShort }}</span></div>
                  <div class="kv-row"><span class="kv-k">Representative</span><span class="kv-v">: {{ d.representative }}</span></div>
                </div>
                <div class="info-banner">
                  <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">info</span>
                  <span>Contact details are masked and shown only where you are authorized.</span>
                </div>
              </div>
            </section>
          </div>

          <div class="col-stack">
            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">chat</span>Dispute Description</div>
              <div class="ecard-body">
                <div class="desc-box">{{ d.description }}</div>
                <div class="kv-list">
                  <div class="kv-row"><span class="kv-k">Incident Date</span><span class="kv-v">: {{ d.incidentDate }}</span></div>
                  <div class="kv-row"><span class="kv-k">Reference</span><span class="kv-link">: {{ d.reference }}</span></div>
                  <div class="kv-row"><span class="kv-k">Expected Outcome</span><span class="kv-v">: {{ d.expectedOutcome }}</span></div>
                </div>
              </div>
            </section>

            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">attach_file</span>Evidence &amp; Attachments</div>
              <div class="ecard-body">
                <div class="attach-row" *ngFor="let att of d.attachments">
                  <div class="attach-lead">
                    <span class="attach-ico"><span class="material-symbols-outlined" aria-hidden="true">{{ att.kind === 'Image' ? 'image' : 'description' }}</span></span>
                    <div>
                      <div class="cell-bold">{{ att.title }}</div>
                      <div class="attach-sub">{{ att.kind }} · {{ att.date }} · by {{ att.by }}</div>
                    </div>
                  </div>
                  <button type="button" class="btn-outline" (click)="viewingAttachment.set(att)">
                    <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                    <span>View</span>
                  </button>
                </div>
                <p *ngIf="d.attachments.length === 0" class="cell-muted" style="margin: 0;">No evidence attached yet.</p>
              </div>
            </section>

            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">edit_note</span>Admin Notes</div>
              <div class="ecard-body">
                <div class="note-box" *ngFor="let n of d.notes">
                  <div>{{ n.text }}</div>
                  <div class="note-meta">
                    <span>{{ n.author }}</span>
                    <span>{{ n.at }}</span>
                    <span class="internal-pill">{{ n.visibility }}</span>
                  </div>
                </div>
                <p *ngIf="d.notes.length === 0" class="cell-muted" style="margin: 0;">No mediation notes recorded yet.</p>
              </div>
            </section>
          </div>
        </div>

        <div class="tohfa-card action-bar">
          <div class="action-bar-left">
            <span class="actions-lbl"><span class="material-symbols-outlined" aria-hidden="true">bolt</span>Actions</span>
            <button type="button" class="btn-outline" (click)="screen.set('timeline')">View Timeline</button>
            <button type="button" class="btn-outline" (click)="openAddNote()">Add Note</button>
            <button type="button" class="btn-outline" (click)="openRequestInfo()">Request Information</button>
          </div>
          <button type="button" class="btn-primary-orange" (click)="openResolution()">
            <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
            <span>Resolve Dispute</span>
          </button>
        </div>
      </div>
    </ng-container>

    <!-- ==================== 3. DISPUTE TIMELINE ==================== -->
    <ng-container *ngIf="screen() === 'timeline' && activeDispute() as d">
      <div class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <button type="button" class="back-tile" aria-label="Back to Dispute Detail" title="Back to Dispute Detail" (click)="screen.set('detail')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge"><span class="material-symbols-outlined" aria-hidden="true">schedule</span></div>
            <div>
              <h1 class="page-title">Dispute Timeline</h1>
              <div class="title-sub-row">
                <span>{{ d.id }}</span>
                <span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span>
              </div>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-outline" (click)="screen.set('detail')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dispute Detail</span>
            </button>
          </div>
        </header>

        <div class="tl-tabs">
          <button type="button" class="tl-tab" [class.active]="tlFilter() === 'all'" (click)="tlFilter.set('all')">All Activity</button>
          <button type="button" class="tl-tab" [class.active]="tlFilter() === 'notes'" (click)="tlFilter.set('notes')">Notes</button>
          <button type="button" class="tl-tab" [class.active]="tlFilter() === 'evidence'" (click)="tlFilter.set('evidence')">Evidence Updates</button>
          <button type="button" class="tl-tab" [class.active]="tlFilter() === 'status'" (click)="tlFilter.set('status')">Status Changes</button>
        </div>

        <div class="tl-cols">
          <div class="tohfa-card">
            <ul class="tl-list">
              <li class="tl-item" *ngFor="let ev of filteredTimeline()">
                <span class="tl-dot"><span class="material-symbols-outlined" aria-hidden="true">{{ ev.icon }}</span></span>
                <div class="tl-body">
                  <div class="tl-title">{{ ev.title }}</div>
                  <div class="tl-desc">{{ ev.description }}</div>
                  <div class="tl-meta">{{ ev.actor }} · {{ ev.at }}</div>
                  <div class="tl-attach-card" *ngIf="ev.attachmentName as name">
                    <span class="cell-bold">{{ name }}</span>
                    <button type="button" class="btn-outline" (click)="previewAttachmentByName(d, name)">View Attachment</button>
                  </div>
                </div>
              </li>
            </ul>
          </div>

          <section class="ecard">
            <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">description</span>Dispute Summary</div>
            <div class="ecard-body kv-list">
              <div class="kv-row"><span class="kv-k">Dispute ID</span><span class="kv-v">{{ d.id }}</span></div>
              <div class="kv-row"><span class="kv-k">Status</span><span class="kv-v"><span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span></span></div>
              <div class="kv-row"><span class="kv-k">Category</span><span class="kv-v">{{ d.category }}</span></div>
              <div class="kv-row"><span class="kv-k">Farmer</span><span class="kv-v">{{ d.raisedBy }}</span></div>
              <div class="kv-row"><span class="kv-k">Last Activity</span><span class="kv-v">{{ d.lastActivity }}</span></div>
            </div>
          </section>
        </div>
      </div>
    </ng-container>

    <!-- ==================== 4. DISPUTE RESOLUTION ==================== -->
    <ng-container *ngIf="screen() === 'resolution' && activeDispute() as d">
      <div class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <button type="button" class="back-tile" aria-label="Back to Dispute Detail" title="Back to Dispute Detail" (click)="screen.set('detail')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge"><span class="material-symbols-outlined" aria-hidden="true">gavel</span></div>
            <div>
              <h1 class="page-title">Dispute Resolution</h1>
              <div class="title-sub-row">
                <span>{{ d.id }}</span>
                <span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span>
              </div>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-outline" (click)="screen.set('list')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Disputes</span>
            </button>
          </div>
        </header>

        <div class="res-cols">
          <div class="tohfa-card form-stack">
            <h2 style="margin: 0; font-size: 16px; font-weight: 800; color: #8a4e15;">Outcome</h2>
            <div>
              <label class="form-lbl" for="res-outcome">Resolution Outcome <span class="req-star">*</span></label>
              <select id="res-outcome" class="text-inp" [(ngModel)]="resOutcome">
                <option value="">Select an outcome</option>
                <option value="Price Adjustment Approved">Price Adjustment Approved</option>
                <option value="Explanation Provided — Upheld">Explanation Provided — Upheld</option>
                <option value="Refund Approved">Refund Approved</option>
                <option value="Partial Settlement">Partial Settlement</option>
              </select>
              <p class="approval-hint">Proposed — Requires TOHFA Approval</p>
            </div>
            <div>
              <label class="form-lbl" for="res-summary">Resolution Summary <span class="req-star">*</span></label>
              <textarea id="res-summary" class="text-inp" placeholder="Summarize resolution findings..." [(ngModel)]="resSummary"></textarea>
            </div>
            <div>
              <label class="form-lbl" for="res-action">Action Taken</label>
              <textarea id="res-action" class="text-inp" placeholder="Describe corrective or mediation action..." [(ngModel)]="resAction"></textarea>
            </div>
            <div>
              <label class="form-lbl" for="res-tohfa">TOHFA Response</label>
              <select id="res-tohfa" class="text-inp" [(ngModel)]="resTohfa">
                <option value="No TOHFA response recorded">No TOHFA response recorded</option>
                <option value="Confirmed adjustment calculation">Confirmed adjustment calculation</option>
                <option value="Price matched accepted PO rate">Price matched accepted PO rate</option>
              </select>
            </div>
            <div>
              <label class="form-lbl" for="res-follow">Follow-up Required</label>
              <select id="res-follow" class="text-inp" [(ngModel)]="resFollowUp">
                <option value="">Select</option>
                <option value="No follow-up required">No follow-up required</option>
                <option value="Verify payout credit within 48h">Verify payout credit within 48h</option>
              </select>
            </div>
            <div>
              <label class="form-lbl" for="res-file">Supporting Attachment (optional)</label>
              <input #resFileInput id="res-file" type="file" style="display: none;" (change)="onResolutionFile($event)" />
              <button type="button" class="dropzone" (click)="resFileInput.click()">
                <span><span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;" aria-hidden="true">upload</span> Upload file</span>
                <span class="dropzone-sub" *ngIf="resFileName">{{ resFileName }}</span>
              </button>
            </div>
            <div class="form-footer-btns">
              <button type="button" class="btn-primary-orange" (click)="submitResolution()">Review &amp; Resolve</button>
              <button type="button" class="btn-outline" (click)="screen.set('detail')">Cancel</button>
            </div>
          </div>

          <div class="col-stack">
            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">description</span>Dispute summary</div>
              <div class="ecard-body">
                <div class="summary-grid">
                  <div><span class="summary-lbl">Dispute</span><span class="summary-val">{{ d.id }}</span></div>
                  <div><span class="summary-lbl">Status</span><span class="pill" [ngClass]="statClass(d.status)">{{ d.status }}</span></div>
                  <div><span class="summary-lbl">Farmer</span><span class="summary-val">{{ d.raisedBy }}</span></div>
                  <div><span class="summary-lbl">Category</span><span class="summary-val">{{ d.category }}</span></div>
                </div>
                <div>
                  <span class="summary-lbl">Subject</span>
                  <span class="summary-val">{{ d.subject }}</span>
                </div>
                <div>
                  <span class="summary-lbl">Original complaint</span>
                  <div style="font-size: 12px; font-weight: 600;">{{ d.description }}</div>
                </div>
                <div class="summary-grid">
                  <div><span class="summary-lbl">TOHFA reference</span><span class="kv-link" style="font-size: 12px;">{{ d.reference }}</span></div>
                  <div><span class="summary-lbl">Evidence</span><span class="summary-val">{{ d.attachments.length }} attached</span></div>
                </div>
              </div>
            </section>

            <section class="ecard">
              <div class="ecard-head"><span class="material-symbols-outlined" aria-hidden="true">chat</span>Previous mediation notes</div>
              <div class="ecard-body">
                <ng-container *ngIf="d.notes.length > 0; else noPrevNotes">
                  <div class="note-box">
                    <div>{{ d.notes[0]!.text }}</div>
                    <div class="note-meta">
                      <span>{{ d.notes[0]!.author }}</span>
                      <span>{{ d.notes[0]!.at }}</span>
                    </div>
                  </div>
                </ng-container>
                <ng-template #noPrevNotes><p class="cell-muted" style="margin: 0;">No previous notes recorded.</p></ng-template>
              </div>
            </section>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ==================== MODALS ==================== -->
    <!-- Add Mediation Note Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="addNoteOpen()" (click)="addNoteOpen.set(false)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="modal-plain-head">
          <h2>Add Mediation Note</h2>
          <button type="button" class="modal-close-x" aria-label="Close" (click)="addNoteOpen.set(false)">×</button>
        </div>
        <div class="form-stack">
          <div>
            <label class="form-lbl" for="note-body">Note <span class="req-star">*</span></label>
            <textarea id="note-body" class="text-inp" placeholder="Record a mediation note" [(ngModel)]="noteText"></textarea>
          </div>
          <div>
            <label class="form-lbl" for="note-vis">Visibility</label>
            <select id="note-vis" class="text-inp" [(ngModel)]="noteVisibility">
              <option value="Internal only">Internal only</option>
              <option value="Visible to Farmer & TOHFA">Visible to Farmer &amp; TOHFA</option>
              <option value="TOHFA Team Only">TOHFA Team Only</option>
            </select>
          </div>
          <div class="modal-two-btns">
            <button type="button" class="btn-outline" (click)="addNoteOpen.set(false)">Cancel</button>
            <button type="button" class="btn-primary-orange" (click)="saveNote()">Save Note</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Request Information Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="reqInfoOpen()" (click)="reqInfoOpen.set(false)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="modal-tint-head">
          <div class="modal-head-lead">
            <span class="modal-head-ico"><span class="material-symbols-outlined" aria-hidden="true">mail</span></span>
            <span>Request Information</span>
          </div>
          <button type="button" class="modal-close-x" aria-label="Close" (click)="reqInfoOpen.set(false)">×</button>
        </div>
        <div class="form-stack">
          <div>
            <label class="form-lbl" for="req-recip">Recipient <span class="req-star">*</span></label>
            <select id="req-recip" class="text-inp" [(ngModel)]="reqRecipient">
              <option value="">Select a recipient</option>
              <option value="Farmer">Farmer ({{ activeDispute()?.raisedBy }})</option>
              <option value="TOHFA">TOHFA ({{ activeDispute()?.otherParty }})</option>
            </select>
          </div>
          <div>
            <label class="form-lbl" for="req-msg">Information requested <span class="req-star">*</span></label>
            <textarea id="req-msg" class="text-inp" maxlength="500" placeholder="Enter the information details you are requesting..." [(ngModel)]="reqDetails"></textarea>
            <div class="char-count">{{ reqDetails.length }} / 500</div>
          </div>
          <div>
            <label class="form-lbl" for="req-file">Supporting attachment (optional)</label>
            <input #reqFileInput id="req-file" type="file" style="display: none;" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" (change)="onReqFile($event)" />
            <button type="button" class="dropzone" (click)="reqFileInput.click()">
              <span><span class="material-symbols-outlined" style="font-size: 18px;" aria-hidden="true">cloud_upload</span> Upload File</span>
              <span class="dropzone-sub">{{ reqFileName || 'PDF, JPG, PNG, DOC, DOCX (Max 10 MB)' }}</span>
            </button>
          </div>
          <div class="modal-two-btns">
            <button type="button" class="btn-outline" (click)="reqInfoOpen.set(false)">Cancel</button>
            <button type="button" class="btn-primary-orange" (click)="submitRequestInfo()">Review Request</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Attachment Preview Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="viewingAttachment() as att" (click)="viewingAttachment.set(null)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="modal-plain-head">
          <h2>{{ att.title }}</h2>
          <button type="button" class="modal-close-x" aria-label="Close" (click)="viewingAttachment.set(null)">×</button>
        </div>
        <div class="desc-box" style="text-align: center; padding: 28px;">
          <span class="material-symbols-outlined" style="font-size: 36px; color: #b76414;" aria-hidden="true">{{ att.kind === 'Image' ? 'image' : 'description' }}</span>
          <div class="cell-bold" style="margin-top: 8px;">{{ att.title }}</div>
          <div class="attach-sub">{{ att.kind }} · Uploaded {{ att.date }} by {{ att.by }}</div>
        </div>
        <div class="modal-two-btns">
          <button type="button" class="btn-outline" (click)="viewingAttachment.set(null)">Close</button>
          <button type="button" class="btn-primary-orange" (click)="notify.emit('Attachment downloaded.'); viewingAttachment.set(null)">Download</button>
        </div>
      </div>
    </div>

    <!-- Create Dispute Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="createOpen()" (click)="createOpen.set(false)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="modal-plain-head">
          <h2>Create Dispute</h2>
          <button type="button" class="modal-close-x" aria-label="Close" (click)="createOpen.set(false)">×</button>
        </div>
        <div class="form-stack">
          <div>
            <label class="form-lbl" for="cr-sub">Dispute Subject <span class="req-star">*</span></label>
            <input id="cr-sub" class="text-inp" placeholder="Enter dispute subject" [(ngModel)]="createSubject" />
          </div>
          <div class="summary-grid">
            <div>
              <label class="form-lbl" for="cr-by">Raised By <span class="req-star">*</span></label>
              <input id="cr-by" class="text-inp" placeholder="Farmer name" [(ngModel)]="createBy" />
            </div>
            <div>
              <label class="form-lbl" for="cr-team">Assigned Team</label>
              <select id="cr-team" class="text-inp" [(ngModel)]="createTeam">
                <option value="Procurement Team (TOHFA)">Procurement Team (TOHFA)</option>
                <option value="Collection Team (TOHFA)">Collection Team (TOHFA)</option>
                <option value="Quality & Grading Team (TOHFA)">Quality &amp; Grading Team (TOHFA)</option>
                <option value="Pricing Team (TOHFA)">Pricing Team (TOHFA)</option>
              </select>
            </div>
          </div>
          <div>
            <label class="form-lbl" for="cr-cat">Category</label>
            <select id="cr-cat" class="text-inp" [(ngModel)]="createCategory">
              <option value="Payment & Payout">Payment &amp; Payout</option>
              <option value="Purchase & Collection">Purchase &amp; Collection</option>
              <option value="Quality & Grading">Quality &amp; Grading</option>
              <option value="Market & Pricing">Market &amp; Pricing</option>
              <option value="Returns & Refunds">Returns &amp; Refunds</option>
            </select>
          </div>
          <div class="modal-two-btns">
            <button type="button" class="btn-outline" (click)="createOpen.set(false)">Cancel</button>
            <button type="button" class="btn-primary-orange" (click)="submitCreateDispute()">Create Dispute</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DisputesMediationComponent {
  @Input() fromDashboard = false;
  @Output() backClick = new EventEmitter<void>();
  @Output() notify = new EventEmitter<string>();

  readonly screen = signal<DisputeScreen>('list');
  readonly disputes = signal<DisputeRecord[]>(seedDisputes());
  readonly activeDisputeId = signal<string>('DIS-2026-0042');
  readonly activeDispute = computed(() => this.disputes().find((d) => d.id === this.activeDisputeId()) ?? this.disputes()[0] ?? null);

  readonly search = signal('');
  readonly statusFilter = signal('');
  readonly categoryFilter = signal('');
  readonly dateFilter = signal('');
  readonly teamFilter = signal('');
  readonly page = signal(1);
  readonly pageSize = 6;

  readonly moreOpen = signal(false);
  readonly tlFilter = signal<TimelineFilter>('all');
  readonly viewingAttachment = signal<DisputeAttachment | null>(null);

  // Add Note Modal state
  readonly addNoteOpen = signal(false);
  noteText = '';
  noteVisibility: DisputeNote['visibility'] = 'Internal only';

  // Request Info Modal state
  readonly reqInfoOpen = signal(false);
  reqRecipient: '' | 'Farmer' | 'TOHFA' = '';
  reqDetails = '';
  reqFileName = '';

  // Resolution form state
  resOutcome = '';
  resSummary = '';
  resAction = '';
  resTohfa = 'No TOHFA response recorded';
  resFollowUp = '';
  resFileName = '';

  // Create Dispute Modal state
  readonly createOpen = signal(false);
  createSubject = '';
  createBy = '';
  createTeam = 'Procurement Team (TOHFA)';
  createCategory: DisputeRecord['category'] = 'Payment & Payout';

  readonly kpis = computed(() => {
    const all = this.disputes();
    return {
      total: all.length,
      underReview: all.filter((d) => d.status === 'Under Review').length,
      awaitingTohfa: all.filter((d) => d.status === 'Awaiting TOHFA').length,
      open: all.filter((d) => d.status === 'Open').length,
    };
  });

  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const st = this.statusFilter();
    const cat = this.categoryFilter();
    const dt = this.dateFilter();
    const tm = this.teamFilter();
    return this.disputes().filter((d) => {
      if (q && !d.id.toLowerCase().includes(q) && !d.subject.toLowerCase().includes(q) && !d.raisedBy.toLowerCase().includes(q)) return false;
      if (st && d.status !== st) return false;
      if (cat && d.category !== cat) return false;
      if (dt && !d.createdDate.includes(dt)) return false;
      if (tm && d.otherParty !== tm) return false;
      return true;
    });
  });

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  readonly pages = computed(() => Array.from({ length: this.totalPages() }, (_, i) => i + 1));
  readonly paged = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.filtered().slice(start, start + this.pageSize);
  });
  readonly pageStart = computed(() => (this.filtered().length === 0 ? 0 : (this.page() - 1) * this.pageSize + 1));
  readonly pageEnd = computed(() => Math.min(this.page() * this.pageSize, this.filtered().length));

  readonly filteredTimeline = computed(() => {
    const d = this.activeDispute();
    if (!d) return [];
    const f = this.tlFilter();
    if (f === 'all') return d.timeline;
    return d.timeline.filter((ev) => ev.kind === f);
  });

  openDetail(d: DisputeRecord): void {
    this.activeDisputeId.set(d.id);
    this.moreOpen.set(false);
    this.screen.set('detail');
  }

  applyFilters(): void {
    this.page.set(1);
    this.notify.emit('Dispute filters applied.');
  }

  resetFilters(): void {
    this.search.set('');
    this.statusFilter.set('');
    this.categoryFilter.set('');
    this.dateFilter.set('');
    this.teamFilter.set('');
    this.page.set(1);
  }

  exportCsv(): void {
    const header = ['DISPUTE ID', 'SUBJECT', 'RAISED BY', 'TEAM', 'CATEGORY', 'STATUS', 'CREATED DATE'];
    const lines = [
      header.join(','),
      ...this.filtered().map((d) => [d.id, `"${d.subject}"`, d.raisedBy, d.otherParty, d.category, d.status, d.createdDate].join(',')),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'disputes-mediation.csv';
    a.click();
    URL.revokeObjectURL(url);
    this.notify.emit('Exported disputes CSV.');
  }

  openAddNote(): void {
    this.noteText = '';
    this.noteVisibility = 'Internal only';
    this.addNoteOpen.set(true);
  }

  saveNote(): void {
    const text = this.noteText.trim();
    const d = this.activeDispute();
    if (!text || !d) {
      this.notify.emit('Enter a mediation note.');
      return;
    }
    const stamp = 'Just now';
    const note: DisputeNote = { id: `note-${Date.now()}`, text, author: 'Super Admin', at: stamp, visibility: this.noteVisibility };
    const event: DisputeTimelineEvent = {
      id: `tl-${Date.now()}`,
      kind: 'notes',
      icon: 'description',
      title: 'Mediation note added',
      description: `Mediation note recorded (${this.noteVisibility.toLowerCase()}).`,
      actor: 'Super Admin',
      at: stamp,
    };
    this.disputes.update((list) =>
      list.map((item) => (item.id === d.id ? { ...item, lastActivity: stamp, notes: [note, ...item.notes], timeline: [...item.timeline, event] } : item)),
    );
    this.addNoteOpen.set(false);
    this.notify.emit('Mediation note saved.');
  }

  openRequestInfo(): void {
    this.reqRecipient = '';
    this.reqDetails = '';
    this.reqFileName = '';
    this.reqInfoOpen.set(true);
  }

  onReqFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.reqFileName = file ? file.name : '';
  }

  submitRequestInfo(): void {
    const d = this.activeDispute();
    const details = this.reqDetails.trim();
    if (!d || !this.reqRecipient || !details) {
      this.notify.emit('Select recipient and enter requested details.');
      return;
    }
    const nextStatus: DisputeStatus = this.reqRecipient === 'Farmer' ? 'Awaiting Farmer' : 'Awaiting TOHFA';
    const stamp = 'Just now';
    const event: DisputeTimelineEvent = {
      id: `tl-${Date.now()}`,
      kind: 'status',
      icon: 'mail',
      title: `Information requested from ${this.reqRecipient}`,
      description: details,
      actor: 'Super Admin',
      at: stamp,
      ...(this.reqFileName ? { attachmentName: this.reqFileName } : {}),
    };
    this.disputes.update((list) =>
      list.map((item) => (item.id === d.id ? { ...item, status: nextStatus, lastActivity: stamp, timeline: [...item.timeline, event] } : item)),
    );
    this.reqInfoOpen.set(false);
    this.notify.emit(`Information request sent (${nextStatus}).`);
  }

  openResolution(): void {
    this.resOutcome = '';
    this.resSummary = '';
    this.resAction = '';
    this.resTohfa = 'No TOHFA response recorded';
    this.resFollowUp = '';
    this.resFileName = '';
    this.screen.set('resolution');
  }

  onResolutionFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.resFileName = file ? file.name : '';
  }

  submitResolution(): void {
    const d = this.activeDispute();
    if (!d || !this.resOutcome || !this.resSummary.trim()) {
      this.notify.emit('Select resolution outcome and enter summary.');
      return;
    }
    const stamp = 'Just now';
    const event: DisputeTimelineEvent = {
      id: `tl-${Date.now()}`,
      kind: 'status',
      icon: 'check_circle',
      title: `Dispute Resolved · ${this.resOutcome}`,
      description: this.resSummary.trim(),
      actor: 'Super Admin',
      at: stamp,
      ...(this.resFileName ? { attachmentName: this.resFileName } : {}),
    };
    this.disputes.update((list) =>
      list.map((item) => (item.id === d.id ? { ...item, status: 'Resolved', lastUpdated: stamp, lastActivity: stamp, timeline: [...item.timeline, event] } : item)),
    );
    this.screen.set('detail');
    this.notify.emit(`${d.id} marked as Resolved.`);
  }

  openCreateDispute(): void {
    this.createSubject = '';
    this.createBy = '';
    this.createTeam = 'Procurement Team (TOHFA)';
    this.createCategory = 'Payment & Payout';
    this.createOpen.set(true);
  }

  submitCreateDispute(): void {
    const subject = this.createSubject.trim();
    const by = this.createBy.trim();
    if (!subject || !by) {
      this.notify.emit('Enter dispute subject and raised by.');
      return;
    }
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const created: DisputeRecord = {
      id: `DIS-2026-00${42 + this.disputes().length}`,
      subject,
      raisedBy: by,
      farmerId: `FMR-00${150 + this.disputes().length}`,
      farmName: `${by} Farm`,
      location: 'Ooty',
      otherParty: this.createTeam,
      teamShort: this.createTeam.replace(' (TOHFA)', ''),
      representative: 'Anitha R',
      category: this.createCategory,
      status: 'Open',
      createdDate: today,
      lastUpdated: today,
      lastActivity: 'Just now',
      assignedTo: 'Super Admin',
      incidentDate: today,
      reference: 'Purchase Order PO-2026-00130',
      expectedOutcome: 'Timely mediation and resolution.',
      description: `${subject} raised by ${by}.`,
      attachments: [],
      notes: [],
      timeline: [{ id: `tl-${Date.now()}`, kind: 'status', icon: 'adjust', title: 'Dispute submitted', description: `${by} raised a new dispute.`, actor: by, at: 'Just now' }],
    };
    this.disputes.update((list) => [created, ...list]);
    this.page.set(1);
    this.createOpen.set(false);
    this.notify.emit(`Created dispute ${created.id}.`);
  }

  previewAttachmentByName(d: DisputeRecord, name: string): void {
    const found = d.attachments.find((a) => a.title === name) ?? { id: 'att-preview', title: name, kind: 'Document', date: d.createdDate, by: d.raisedBy };
    this.viewingAttachment.set(found);
  }

  catClass(cat: DisputeRecord['category']): string {
    if (cat === 'Payment & Payout') return 'dcat-pay';
    if (cat === 'Purchase & Collection') return 'dcat-pur';
    if (cat === 'Quality & Grading') return 'dcat-qual';
    if (cat === 'Market & Pricing') return 'dcat-mkt';
    return 'dcat-ret';
  }

  statClass(st: DisputeStatus): string {
    if (st === 'Under Review') return 'dstat-review';
    if (st === 'Awaiting TOHFA') return 'dstat-awaiting';
    if (st === 'Open') return 'dstat-open';
    if (st === 'Resolved') return 'dstat-resolved';
    return 'dstat-farmer';
  }
}
