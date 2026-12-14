// Which lucide icon stands for what, so the same thing looks the same everywhere.
import type { Component } from 'svelte';
import Activity from '@lucide/svelte/icons/activity';
import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
import Banknote from '@lucide/svelte/icons/banknote';
import Building from '@lucide/svelte/icons/building';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import CircleDashed from '@lucide/svelte/icons/circle-dashed';
import CreditCard from '@lucide/svelte/icons/credit-card';
import FileText from '@lucide/svelte/icons/file-text';
import FileX from '@lucide/svelte/icons/file-x';
import Gift from '@lucide/svelte/icons/gift';
import Globe from '@lucide/svelte/icons/globe';
import HandHeart from '@lucide/svelte/icons/hand-heart';
import HeartPulse from '@lucide/svelte/icons/heart-pulse';
import Landmark from '@lucide/svelte/icons/landmark';
import LayoutList from '@lucide/svelte/icons/layout-list';
import MessageSquare from '@lucide/svelte/icons/message-square';
import Network from '@lucide/svelte/icons/network';
import Percent from '@lucide/svelte/icons/percent';
import ReceiptText from '@lucide/svelte/icons/receipt-text';
import Search from '@lucide/svelte/icons/search';
import Send from '@lucide/svelte/icons/send';
import Signature from '@lucide/svelte/icons/signature';
import UserPlus from '@lucide/svelte/icons/user-plus';
import Users from '@lucide/svelte/icons/users';
import Wallet from '@lucide/svelte/icons/wallet';
import ArrowDownLeft from '@lucide/svelte/icons/arrow-down-left';
import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
import Calendar from '@lucide/svelte/icons/calendar';
import CalendarArrowDown from '@lucide/svelte/icons/calendar-arrow-down';
import CalendarArrowUp from '@lucide/svelte/icons/calendar-arrow-up';
import CircleDot from '@lucide/svelte/icons/circle-dot';
import DollarSign from '@lucide/svelte/icons/dollar-sign';
import Flag from '@lucide/svelte/icons/flag';
import Folder from '@lucide/svelte/icons/folder';
import FolderTree from '@lucide/svelte/icons/folder-tree';
import Handshake from '@lucide/svelte/icons/handshake';
import Paperclip from '@lucide/svelte/icons/paperclip';
import Shapes from '@lucide/svelte/icons/shapes';
import StickyNote from '@lucide/svelte/icons/sticky-note';
import Store from '@lucide/svelte/icons/store';
import House from '@lucide/svelte/icons/house';
import ListOrdered from '@lucide/svelte/icons/list-ordered';
import Tag from '@lucide/svelte/icons/tag';
import TrendingUp from '@lucide/svelte/icons/trending-up';
import User from '@lucide/svelte/icons/user';
import UserStar from '@lucide/svelte/icons/user-star';
import { ACTIVITY_GROUPS, type ActivityGroup } from './activity';
import type { SearchMode } from './search/modes';

type Icon = Component<Record<string, unknown>>;

/** Transaction types and HCB record kinds. */
const TYPES: Record<string, Icon> = {
	card_charge: CreditCard,
	card_force_capture: CreditCard,
	card: CreditCard,
	transfer: ArrowLeftRight,
	donation: HandHeart,
	card_grant: Gift,
	reimbursed_expense: ReceiptText,
	hcb_fee: Percent,
	bank_account_transaction: Landmark,
	ach_transfer: Send,
	// HCB's Payments, mostly to contractors.
	payment: Send,
	invoice: FileText,
	check: Signature,
	check_deposit: ArrowDownToLine,
	wire_transfer: Globe,
	wise_transfer: Globe,
	paypal_transfer: Wallet
};

export const typeIcon = (type: string | null): Icon => (type && TYPES[type]) || CircleDashed;

export const GROUP_ICONS: Record<ActivityGroup, Icon> = {
	card: CreditCard,
	money: Banknote,
	reimbursements: ReceiptText,
	comments: MessageSquare,
	team: UserPlus,
	orgs: Building
};

/** Money events use their transaction type's icon. */
const MONEY_KEYS: [string, string][] = [
	['donation.', 'donation'],
	['invoice.', 'invoice'],
	['disbursement.', 'transfer'],
	['ach_transfer.', 'ach_transfer'],
	['wire.', 'wire_transfer'],
	['wise_transfer.', 'wise_transfer'],
	['paypal_transfer.', 'paypal_transfer'],
	['increase_check.', 'check'],
	['check_deposit.', 'check_deposit']
];

/** An activity feed event, by its key's type or group. */
export function activityIcon(key: string): Icon {
	const money = MONEY_KEYS.find(([prefix]) => key.startsWith(prefix));
	if (money) return typeIcon(money[1]);
	for (const [group, g] of Object.entries(ACTIVITY_GROUPS) as [ActivityGroup, (typeof ACTIVITY_GROUPS)[ActivityGroup]][])
		if (g.prefixes.some((p) => key.startsWith(p))) return GROUP_ICONS[group];
	return Activity;
}

export const MODE_ICONS: Record<SearchMode, Icon> = {
	transactions: ArrowLeftRight,
	orgs: Building,
	users: Users,
	cards: CreditCard,
	grants: Gift,
	records: FileX,
	activity: Activity
};

/** The site's own pages. */
/** Home in the phone menu: the front page, not a search. */
export const HOME_ICON: Icon = House;

export const PAGE_ICONS: Record<string, Icon> = {
	'/': Search,
	'/?mode=transactions': LayoutList,
	'/feed': Activity,
	'/merchants': Store,
	'/transfers': Network,
	'/rankings': ListOrdered,
	'/stats': ChartColumn,
	'/status': HeartPulse
};

/** Search filters, by key. */
export const FILTER_ICONS: Record<string, Icon> = {
	in: Search,
	memo: StickyNote,
	merchant: Store,
	org: Building,
	user: User,
	to: ArrowUpRight,
	from: ArrowDownLeft,
	sponsor: Handshake,
	type: Shapes,
	amount: DollarSign,
	after: CalendarArrowUp,
	before: CalendarArrowDown,
	on: Calendar,
	is: CircleDot,
	has: Paperclip,
	tag: Tag,
	category: Folder,
	card: CreditCard,
	grant: Gift,
	'grant-status': Gift,
	country: Flag,
	continent: Globe,
	parent: FolderTree,
	creator: UserStar,
	balance: Wallet,
	raised: TrendingUp,
	transactions: ArrowLeftRight,
	status: CircleDot
};
