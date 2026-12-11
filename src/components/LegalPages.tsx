import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Hash,
  Loader2,
  Mail,
  MapPin,
  Menu,
  Music,
  Phone,
  RotateCcw,
  Shield,
  X,
} from 'lucide-react';
import { BrandLogo, PlatformLogo } from './PlatformLogos';

const SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

const SHADOW_MD =
  'shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)]';

const SHADOW_LG =
  'shadow-[0_2.8px_2.2px_rgba(0,_0,_0,_0.034),_0_6.7px_5.3px_rgba(0,_0,_0,_0.048),_0_12.5px_10px_rgba(0,_0,_0,_0.06),_0_22.3px_17.9px_rgba(0,_0,_0,_0.072),_0_41.8px_33.4px_rgba(0,_0,_0,_0.086),_0_100px_80px_rgba(0,_0,_0,_0.12)]';

type LegalPageType = 'how-to' | 'terms' | 'privacy' | 'dmca' | 'about' | 'contact';

interface LegalPagesProps {
  currentPage: LegalPageType;
  onBack: () => void;
  onNavigate: (page: LegalPageType) => void;
}

const PLATFORMS = [
  { id: 'facebook', label: 'Facebook', color: '#1877F2' },
  { id: 'instagram', label: 'Instagram', color: '#E4405F' },
  { id: 'threads', label: 'Threads', color: '#000000' },
  { id: 'x', label: 'X (Twitter)', color: '#000000' },
  { id: 'linkedin', label: 'LinkedIn', color: '#0A66C2' },
  { id: 'tiktok', label: 'TikTok', color: '#000000' },
  { id: 'youtube', label: 'YouTube', color: '#FF0000' },
] as const;

const NAV_ITEMS: Array<{ id: LegalPageType; label: string }> = [
  { id: 'how-to', label: 'How to Use' },
  { id: 'terms', label: 'Terms of Use' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'dmca', label: 'DMCA Policy' },
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
];

const PLATFORM_INSTRUCTIONS: Record<string, { mobile: string; desktop: string }> = {
  facebook: {
    mobile: 'Open the Facebook app, tap the three-dot menu on any public Reel or video post, and select "Copy link".',
    desktop: 'On facebook.com, click the three-dot menu on any public Reel or video post, then choose "Copy link".',
  },
  instagram: {
    mobile: 'Open the Instagram app, tap the three-dot menu on any public Reel, video, or IGTV post, and select "Copy link".',
    desktop: 'On instagram.com, click the three-dot menu on any public Reel or video post, then choose "Copy link".',
  },
  threads: {
    mobile: 'Open the Threads app, tap the share icon on any public post with video, and select "Copy link".',
    desktop: 'On threads.net, click the share icon on any public post with video, then choose "Copy link".',
  },
  x: {
    mobile: 'Open the X app, tap the share icon on any public video post, and select "Copy link".',
    desktop: 'On x.com, click the share icon on any public video post, then choose "Copy link to post".',
  },
  linkedin: {
    mobile: 'Open the LinkedIn app, tap the three-dot menu on any public video post, and select "Copy link to post".',
    desktop: 'On linkedin.com, click the three-dot menu on any public video post, then choose "Copy link to post".',
  },
  tiktok: {
    mobile: 'Open the TikTok app, tap the share arrow on any public video, and select "Copy link".',
    desktop: 'On tiktok.com, click the share arrow on any public video, then choose "Copy link".',
  },
  youtube: {
    mobile: 'Open the YouTube app, tap "Share" on any public video or Short, and select "Copy link".',
    desktop: 'On youtube.com, click "Share" on any public video or Short, then choose "Copy".',
  },
};

export default function LegalPages({ currentPage, onBack, onNavigate }: LegalPagesProps) {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedItem(label);
      setTimeout(() => setCopiedItem(null), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedItem(label);
      setTimeout(() => setCopiedItem(null), 2000);
    }
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'how-to':
        return <HowToGuide onCopy={handleCopy} copiedItem={copiedItem} />;
      case 'terms':
        return <TermsOfUse />;
      case 'privacy':
        return <PrivacyPolicy />;
      case 'dmca':
        return <DMCAPolicy />;
      case 'about':
        return <AboutPage />;
      case 'contact':
        return <ContactPage onCopy={handleCopy} copiedItem={copiedItem} />;
      default:
        return <HowToGuide onCopy={handleCopy} copiedItem={copiedItem} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900" style={{ backgroundColor: 'var(--bg-page)' }}>
      {/* Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'rgba(255, 255, 255, 0.86)',
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-[var(--bg-well)] transition-colors"
            aria-label="Back to tool"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline font-semibold text-sm">Back to Tool</span>
          </button>

          <div className="flex-1 flex items-center justify-center">
            <h1 className="text-sm sm:text-base font-bold tracking-tight flex items-center gap-2">
              <BrandLogo className="h-5 w-5" />
              Graborix
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tool</span>
            </button>
          </div>
        </div>
      </header>

      {/* Side Navigation (Desktop) */}
      <div className="hidden lg:block max-w-4xl mx-auto px-4 py-4">
        <nav className="flex flex-wrap gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                currentPage === item.id
                  ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-[var(--bg-well)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-8">
        {/* Mobile Navigation Tabs */}
        <div className="lg:hidden mb-6 overflow-x-auto pb-2">
          <nav className="flex gap-2 min-w-max" style={{ borderColor: 'var(--border-subtle)' }}>
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                  currentPage === item.id
                    ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                    : 'text-muted-foreground hover:text-foreground hover:bg-[var(--bg-well)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div
          className={`rounded-2xl p-5 sm:p-6 lg:p-8 ${SHADOW_LG}`}
          style={{ backgroundColor: 'var(--bg-surface)' }}
        >
          {renderPage()}
        </div>
      </main>

      {/* Footer */}
      <footer
        className="border-t mt-12"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-2 max-w-md">
            <div className="flex items-center gap-2">
              <BrandLogo className="h-7 w-7" />
              <span className="font-bold text-sm">Graborix</span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                by Orixin Labs
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Graborix is a free downloader by Orixin Labs for public videos, audio, and captions from social platforms.
            </p>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc., ByteDance Ltd., X Corp., LinkedIn Corporation, or Google LLC.
            </p>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Zero media hosting: files stream directly from source CDNs to your device.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-4 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <a href="https://orixinlabs.com" target="_blank" rel="noopener noreferrer" className="hover:opacity-75">
              Orixin Labs
            </a>
            <span className="text-muted-foreground">·</span>
            <a href="mailto:legal@orixinlabs.com" className="hover:opacity-75">
              legal@orixinlabs.com
            </a>
            <span className="text-muted-foreground">·</span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-well)', color: 'var(--text-muted)' }}>
              Request ID
            </span>
          </div>
        </div>
        <div className="border-t px-4 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            © 2026 Orixin Labs. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}

function HowToGuide({ onCopy, copiedItem }: { onCopy: (text: string, label: string) => void; copiedItem: string | null }) {
  const [activePlatform, setActivePlatform] = useState<string>('facebook');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">How to Download with Graborix</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Grab public videos, audio tracks, and captions from 7 platforms in three steps.
        </p>
      </div>

      {/* Three-Step Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StepCard number="01" icon={<Copy className="w-5 h-5" />} title="Copy the Link" description="Open any public post on a supported platform and copy its URL." />
        <StepCard number="02" icon={<Film className="w-5 h-5" />} title="Paste & Grab" description="Paste the link into Graborix and tap Grab Media. Select your quality and format." />
        <StepCard number="03" icon={<RotateCcw className="w-5 h-5" />} title="Save to Device" description="Files download directly to your device. History stays in your browser." />
      </div>

      {/* Platform Tabs */}
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="tablist">
          {PLATFORMS.map((platform) => (
            <button
              key={platform.id}
              type="button"
              role="tab"
              aria-selected={activePlatform === platform.id}
              onClick={() => setActivePlatform(platform.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                activePlatform === platform.id
                  ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-[var(--bg-well)]'
              }`}
            >
              <PlatformLogo platform={platform.id as any} className="w-4 h-4" />
              <span>{platform.label}</span>
            </button>
          ))}
        </div>

        <div className="space-y-4 p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-well)' }}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InstructionCard
              title="On Mobile"
              icon={<Menu className="w-4 h-4" />}
              steps={[
                PLATFORM_INSTRUCTIONS[activePlatform].mobile,
                'Open Graborix in your browser or tap "Paste & Grab" from the share sheet.',
                'Select MP4 resolution or Extract Audio, then tap Download.',
              ]}
            />
            <InstructionCard
              title="On Desktop"
              icon={<Globe className="w-4 h-4" />}
              steps={[
                PLATFORM_INSTRUCTIONS[activePlatform].desktop,
                'Paste the link into Graborix at graborix.com and click Grab Media.',
                'Choose your preferred quality, then click Download to save.',
              ]}
            />
          </div>

          <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>What You Get</h4>
            <div className="flex flex-wrap gap-2">
              <Badge icon={<Film className="w-3.5 h-3.5" />} label="HD / SD MP4 Video" />
              <Badge icon={<Music className="w-3.5 h-3.5" />} label="M4A / WAV Audio" />
              <Badge icon={<FileText className="w-3.5 h-3.5" />} label="Post Caption" />
              <Badge icon={<Hash className="w-3.5 h-3.5" />} label="Hashtags" />
            </div>
          </div>
        </div>
      </div>

      {/* FAQ Section */}
      <div className="space-y-4">
        <h3 className="text-xl font-bold">Frequently Asked Questions</h3>
        <div className="space-y-3">
          {HOW_TO_FAQS.map((faq, idx) => (
            <FAQItem
              key={faq.question}
              question={faq.question}
              answer={faq.answer}
              index={idx}
              openIndex={openFaqIndex}
              onToggle={() => setOpenFaqIndex(openFaqIndex === idx ? null : idx)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function StepCard({ number, icon, title, description }: { number: string; icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className={`rounded-2xl p-5 space-y-3 ${SHADOW_MD}`} style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div className="flex items-center justify-between">
        <div className="h-9 w-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
          {icon}
        </div>
        <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>Step {number}</span>
      </div>
      <h3 className="text-base font-bold">{title}</h3>
      <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{description}</p>
    </div>
  );
}

function InstructionCard({ title, icon, steps }: { title: string; icon: React.ReactNode; steps: string[] }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
        {icon}
        {title}
      </div>
      <ol className="space-y-2">
        {steps.map((step, idx) => (
          <li key={idx} className="flex gap-3 text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <span className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
              {idx + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Badge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
      {icon}
      {label}
    </span>
  );
}

const HOW_TO_FAQS = [
  {
    question: 'Which platforms does Graborix support?',
    answer: 'Facebook, Instagram, Threads, X (Twitter), LinkedIn, TikTok, and YouTube (including Shorts). All public posts, Reels, videos, and Shorts are supported.',
  },
  {
    question: 'Can I download from private accounts or friends-only posts?',
    answer: 'No. Graborix only accesses publicly shared content. It never asks for your login credentials or cookies, so private or restricted posts cannot be downloaded.',
  },
  {
    question: 'What video qualities are available?',
    answer: 'Graborix provides the highest available quality (HD) and standard quality (SD) options for each video, depending on what the source platform offers.',
  },
  {
    question: 'Can I extract just the audio?',
    answer: 'Yes. For any video, you can extract the audio track as M4A (AAC) or WAV (PCM) directly in your browser. No server-side processing required.',
  },
  {
    question: 'Where do downloaded files go?',
    answer: 'Files save to your device\'s default Downloads folder. Your download history is stored locally in your browser and never leaves your device.',
  },
  {
    question: 'Is there a limit on how many videos I can download?',
    answer: 'No. Graborix is free with no daily limits, no sign-up required, and no watermarks added to your downloads.',
  },
  {
    question: 'Can I use Graborix on iPhone or Android?',
    answer: 'Yes. Graborix works in any modern mobile browser. Install it as a PWA from your browser\'s menu for one-tap access and share-sheet integration.',
  },
];

function TermsOfUse() {
  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Terms of Use</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Effective Date: December 2026</p>
      </div>

      <CalloutBox>
        <strong>Important: </strong>
        Graborix is an independent web utility operated by Orixin Labs and is not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc. (Facebook, Instagram, Threads), ByteDance Ltd. (TikTok), X Corp., LinkedIn Corporation, or Google LLC (YouTube).
      </CalloutBox>

      <CalloutBox variant="warning">
        <strong>Permitted Use: </strong>
        You may use Graborix only for content you own, have explicit permission to download, or are legally entitled to use for personal, non-commercial purposes.
      </CalloutBox>

      <LegalSection title="Acceptable Use" items={[
        'Download only publicly accessible content from supported platforms.',
        'Do not attempt to download from private, restricted, or age-gated accounts.',
        'Do not bypass access controls, paywalls, or authentication mechanisms.',
        'Do not use automated scripts, bots, or scrapers to extract content at scale.',
        'Respect intellectual property rights and platform terms of service.',
        'Use downloaded content only for personal, non-commercial purposes unless you hold the necessary rights.',
      ]} />

      <LegalSection title="No Warranties" items={[
        'Graborix is provided "AS IS" and "AS AVAILABLE" without warranties of any kind.',
        'We do not guarantee availability, accuracy, or reliability of the service.',
        'Third-party platforms may change their APIs or block extraction at any time.',
        'We are not responsible for any content downloaded through this service.',
      ]} />

      <LegalSection title="Limitation of Liability" items={[
        'Orixin Labs shall not be liable for any indirect, incidental, or consequential damages.',
        'Maximum liability is limited to the amount you paid for the service (zero).',
        'You assume all risk for your use of downloaded content.',
      ]} />

      <LegalSection title="Modifications" items={[
        'We may modify or discontinue the service at any time without notice.',
        'These terms may be updated; continued use constitutes acceptance.',
      ]} />
    </div>
  );
}

function PrivacyPolicy() {
  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Privacy Policy</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Effective Date: December 2026</p>
      </div>

      <CalloutBox variant="success">
        <strong>Zero Media Storage: </strong>
        Graborix never hosts, stores, or archives downloaded videos, audio, or images on its servers. All media files stream directly from third-party source CDNs to your device.
      </CalloutBox>

      <CalloutBox>
        <strong>Smart Paste / Clipboard Privacy: </strong>
        Clipboard checks happen strictly locally inside your browser upon interaction. No URL is transmitted until you initiate extraction.
      </CalloutBox>

      <LegalSection title="Data We Do Not Collect" items={[
        'No account registration or personal identifiers required.',
        'No cookies or tracking pixels for advertising.',
        'No storage of downloaded media files on our servers.',
        'No logging of extracted URLs beyond minimal telemetry (request count, platform, status).',
      ]} />

      <LegalSection title="Local Browser Storage" items={[
        'Download history (titles, platforms, timestamps) stays in your browser\'s localStorage.',
        'Theme preference (light/dark) stored locally.',
        'Admin session token (for /grabmaster) stored in sessionStorage only.',
        'You can clear all local data anytime from the Download Log page.',
      ]} />

      <LegalSection title="Analytics & Security" items={[
        'Google Analytics (G-D4F33P7981) and Google Tag Manager (GTM-W6QX889X) for anonymized usage telemetry.',
        'Cloudflare edge security and Turnstile protections for abuse prevention.',
        'No personally identifiable information sent to analytics providers.',
        'IP addresses are not stored or logged by Graborix.',
      ]} />

      <LegalSection title="Third-Party Requests" items={[
        'Extraction requests are sent to the target platform\'s public endpoints or configured fallback engines.',
        'Referrer headers may be sent as required by the target platform.',
        'No user data is shared with third parties beyond what is necessary for extraction.',
      ]} />

      <LegalSection title="Your Rights" items={[
        'Clear all local data via the Download Log page.',
        'Revoke admin session via the Lock button in /grabmaster.',
        'Contact legal@orixinlabs.com for data protection inquiries.',
      ]} />
    </div>
  );
}

function DMCAPolicy() {
  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">DMCA & Copyright Policy</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Effective Date: December 2026</p>
      </div>

      <CalloutBox>
        <strong>Respect for Rights: </strong>
        Graborix respects intellectual property rights. We provide a tool for downloading publicly accessible content; we do not host or index infringing material.
      </CalloutBox>

      <LegalSection title="Takedown & Block Requests" items={[
        'Rights holders may submit DMCA takedown or block notices to legal@orixinlabs.com.',
        'Include the exact post URL(s) and proof of ownership or authorization.',
        'Graborix can block specific URLs or identifiers from being processed.',
        'We respond to valid notices promptly in accordance with applicable law.',
      ]} />

      <LegalSection title="Counter-Notification" items={[
        'If your content was blocked in error, you may submit a counter-notification to legal@orixinlabs.com.',
        'Include the blocked URL, your contact information, and a statement of good faith belief.',
        'We will review and restore access if the claim is valid.',
      ]} />

      <LegalSection title="Repeat Infringers" items={[
        'Accounts or patterns associated with repeated copyright violations may be blocked.',
        'We reserve the right to terminate access for repeat infringers.',
      ]} />

      <LegalSection title="Limitations" items={[
        'Graborix does not host, store, or transmit media files through its servers.',
        'All media streams directly from the source platform\'s CDN to the user\'s device.',
        'We cannot "remove" content from the source platform; we can only block extraction via our tool.',
      ]} />
    </div>
  );
}

function AboutPage() {
  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">About Graborix</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Built by Orixin Labs</p>
      </div>

      <CalloutBox>
        <strong>Mission: </strong>
        Orixin Labs builds fast, privacy-first browser utilities that respect user autonomy and platform boundaries.
      </CalloutBox>

      <LegalSection title="What We Stand For" items={[
        'Zero tracking, zero ads, zero account requirements.',
        'Media streams directly from source — no proxying, no server-side storage.',
        'Local-first architecture: your data never leaves your device.',
        'Open about our limitations: we only access public content.',
      ]} />

      <LegalSection title="Our Products" items={[
        'Graborix — Public video, audio, and caption downloader for 7 platforms.',
        'Framorix — Frame-accurate video seeker and thumbnail extractor.',
        'More privacy-first tools coming soon.',
      ]} />

      <LegalSection title="Technology Stack" items={[
        'React 19, Tailwind CSS v4, TypeScript.',
        'Cloudflare Workers & Pages for global edge deployment.',
        'Multi-tier extraction: Edge → Hugging Face (Cobalt) → VPS Engine.',
        'Client-side audio extraction (WAV/M4A) via WebCodecs / MediaRecorder.',
      ]} />

      <LegalSection title="Contact" items={[
        'General: contact@orixinlabs.com',
        'Legal: legal@orixinlabs.com',
        'Website: https://orixinlabs.com',
      ]} />
    </div>
  );
}

function ContactPage({ onCopy, copiedItem }: { onCopy: (text: string, label: string) => void; copiedItem: string | null }) {
  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Contact Us</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>We\'d love to hear from you</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ContactCard
          icon={<Mail className="w-5 h-5" />}
          title="General Inquiries"
          value="contact@orixinlabs.com"
          onCopy={() => onCopy('contact@orixinlabs.com', 'contact@orixinlabs.com')}
          copied={copiedItem === 'contact@orixinlabs.com'}
        />
        <ContactCard
          icon={<Shield className="w-5 h-5" />}
          title="Legal & DMCA"
          value="legal@orixinlabs.com"
          onCopy={() => onCopy('legal@orixinlabs.com', 'legal@orixinlabs.com')}
          copied={copiedItem === 'legal@orixinlabs.com'}
        />
        <ContactCard
          icon={<Globe className="w-5 h-5" />}
          title="Website"
          value="orixinlabs.com"
          onCopy={() => onCopy('https://orixinlabs.com', 'https://orixinlabs.com')}
          copied={copiedItem === 'https://orixinlabs.com'}
          href="https://orixinlabs.com"
        />
        <ContactCard
          icon={<MapPin className="w-5 h-5" />}
          title="Company"
          value="Orixin Labs"
          onCopy={() => onCopy('Orixin Labs', 'Orixin Labs')}
          copied={copiedItem === 'Orixin Labs'}
        />
      </div>

      <div className="space-y-4">
        <h3 className="text-lg font-semibold" style={{ color: 'var(--text-secondary)' }}>Common Topics</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            'Feature requests or platform suggestions',
            'Bug reports or extraction failures',
            'Privacy or data protection questions',
            'DMCA or copyright concerns',
            'Partnership or integration inquiries',
            'Press or media requests',
          ].map((topic, idx) => (
            <div key={idx} className="p-3 rounded-xl border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-well)' }}>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{topic}</p>
            </div>
          ))}
        </div>
      </div>

      <CalloutBox>
        <strong>Response Time: </strong>
        We typically respond within 1-2 business days. For urgent security issues, please include "SECURITY" in the subject line.
      </CalloutBox>
    </div>
  );
}

function ContactCard({ icon, title, value, onCopy, copied, href }: { icon: React.ReactNode; title: string; value: string; onCopy: () => void; copied: boolean; href?: string }) {
  const content = href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:opacity-75" style={{ color: 'var(--accent-primary)' }}>
      {value}
      <ExternalLink className="w-3 h-3 ml-1 inline" />
    </a>
  ) : (
    <span className="text-sm font-mono" style={{ color: 'var(--text-secondary)' }}>{value}</span>
  );

  return (
    <div className={`p-4 rounded-xl border ${SHADOW_SM} flex items-center gap-4 ${href ? 'cursor-pointer' : ''}`} style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}>
      <div className="h-10 w-10 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{title}</p>
        <div className="flex items-center gap-2 mt-0.5">
          {content}
          {!href && (
            <button
              type="button"
              onClick={onCopy}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-well)] transition-colors"
              aria-label={copied ? 'Copied' : 'Copy to clipboard'}
            >
              {copied ? (
                <CheckCircle className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CalloutBox({ children, variant }: { children: React.ReactNode; variant?: 'default' | 'warning' | 'success' }) {
  const styles: Record<string, { bg: string; border: string; text: string }> = {
    default: { bg: 'rgba(14, 165, 233, 0.1)', border: 'rgba(14, 165, 233, 0.3)', text: 'var(--text-primary)' },
    warning: { bg: 'rgba(249, 115, 22, 0.1)', border: 'rgba(249, 115, 22, 0.3)', text: 'var(--text-primary)' },
    success: { bg: 'rgba(34, 197, 94, 0.1)', border: 'rgba(34, 197, 94, 0.3)', text: 'var(--text-primary)' },
  };
  const s = styles[variant || 'default'];
  return (
    <div
      className="rounded-xl p-4 border"
      style={{ backgroundColor: s.bg, borderColor: s.border, color: s.text }}
    >
      <div className="text-sm leading-relaxed">{children}</div>
    </div>
  );
}

function LegalSection({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-semibold" style={{ color: 'var(--text-secondary)' }}>{title}</h3>
      <ul className="space-y-2">
        {items.map((item, idx) => (
          <li key={idx} className="flex gap-3 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <span className="flex-shrink-0 w-1.5 h-1.5 rounded-full mt-2" style={{ backgroundColor: 'var(--accent-primary)' }} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FAQItem({ question, answer, index, openIndex, onToggle }: { question: string; answer: string; index: number; openIndex: number | null; onToggle: () => void }) {
  const isOpen = openIndex === index;
  return (
    <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}>
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-4 py-4 text-left flex items-center justify-between gap-4 text-sm font-semibold cursor-pointer"
      >
        <span>{question}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
      </button>
      {isOpen && (
        <div className="px-4 pb-4 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {answer}
        </div>
      )}
    </div>
  );
}