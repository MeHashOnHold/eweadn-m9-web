import { memo, type MouseEvent, type RefObject } from 'react';
import { ExternalLink, GitFork, X } from 'lucide-react';

export const DEFAULT_GITHUB_REPOSITORY = 'MeHashOnHold/eweadn-m9-web';

export function parseRepositoryUrl(
  raw: string | undefined,
  fallback = DEFAULT_GITHUB_REPOSITORY
): string {
  const repository = raw?.trim();
  if (repository && /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    const segments = repository.split('/');
    if (segments.length === 2 && !segments.some((segment) => segment === '.' || segment === '..')) {
      return `https://github.com/${repository}`;
    }
  }
  return `https://github.com/${fallback}`;
}

export function detectBrowserSummary(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  webHidSupported = typeof navigator !== 'undefined' && 'hid' in navigator
): string {
  const browserMatch =
    userAgent.match(/Edg\/(\d+)/) ??
    userAgent.match(/OPR\/(\d+)/) ??
    userAgent.match(/Chrome\/(\d+)/) ??
    userAgent.match(/Firefox\/(\d+)/) ??
    userAgent.match(/Version\/(\d+).*Safari\//);

  let browser = 'Unknown browser';
  if (browserMatch) {
    const [matched, version] = browserMatch;
    if (matched.startsWith('Edg/')) browser = `Edge ${version}`;
    else if (matched.startsWith('OPR/')) browser = `Opera ${version}`;
    else if (matched.startsWith('Chrome/')) browser = `Chrome ${version}`;
    else if (matched.startsWith('Firefox/')) browser = `Firefox ${version}`;
    else browser = `Safari ${version}`;
  }

  return `${browser} · WebHID ${webHidSupported ? 'available' : 'unavailable'}`;
}

export function buildUsbCReportUrl(repoUrl: string, browserSummary = detectBrowserSummary()): string {
  const params = new URLSearchParams({
    template: 'usb-c-report.yml',
    browser: browserSummary,
  });
  return `${repoUrl}/issues/new?${params.toString()}`;
}

export const projectUrl = parseRepositoryUrl(import.meta.env.VITE_GITHUB_REPOSITORY);
const forkUrl = `${projectUrl}/fork`;
const issuesUrl = `${projectUrl}/issues`;
const contributingUrl = `${projectUrl}/blob/main/CONTRIBUTING.md`;
const hardwareTestUrl = `${contributingUrl}#physical-hardware-test-procedure`;
const protocolUrl = `${projectUrl}/blob/main/docs/PROTOCOL.md`;
const roadmapUrl = `${projectUrl}/blob/main/docs/ROADMAP.md`;

function closeOnBackdropClick(event: MouseEvent<HTMLDialogElement>) {
  if (event.target === event.currentTarget) {
    event.currentTarget.close();
  }
}

export const ConnectionSupport = memo(function ConnectionSupport({
  dialogRef,
  contributionRef,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  contributionRef: RefObject<HTMLDialogElement | null>;
}) {
  const usbCReportUrl = buildUsbCReportUrl(projectUrl);

  return (
    <>
      <dialog
        ref={dialogRef}
        className="modal-card"
        aria-labelledby="support-heading"
        onClick={closeOnBackdropClick}
      >
        <header className="modal-header">
          <h2 id="support-heading" className="atelier-title">USB-C wired mode</h2>
          <form method="dialog">
            <button className="btn btn-sm" aria-label="Close USB-C help">
              <X size={15} aria-hidden="true" />
            </button>
          </form>
        </header>
        <div className="connection-support-content">
          <p>
            The mouse may charge over USB-C but stop moving or clicking when the 2.4 GHz receiver
            is unplugged. Use the 2.4 GHz receiver if wired input fails.
          </p>

          <section className="support-section">
            <h3>1. Share a test result on GitHub</h3>
            <p>
              Unplug the 2.4 GHz receiver and let us know what worked or failed over USB-C. Working
              wired reports are just as useful as failures.
            </p>
            <div className="support-actions">
              <a
                className="btn btn-sm btn-primary"
                href={usbCReportUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={14} aria-hidden="true" />
                Report USB-C Test on GitHub
              </a>
            </div>
          </section>

          <section className="support-section">
            <h3>2. Help investigate &amp; send a pull request</h3>
            <p>
              Wired mode uses USB ID <code>0x1D57:0xFA7F</code>. If you can capture HID traces or
              verify wired behavior on your setup, follow the hardware test guide and open a PR.
            </p>
            <div className="support-links">
              <a href={hardwareTestUrl} target="_blank" rel="noopener noreferrer">
                Hardware test procedure
              </a>
              <a href={protocolUrl} target="_blank" rel="noopener noreferrer">
                Protocol spec
              </a>
              <a href={forkUrl} target="_blank" rel="noopener noreferrer">
                Fork &amp; start a PR
              </a>
            </div>
          </section>
        </div>
      </dialog>

      <dialog
        ref={contributionRef}
        className="modal-card"
        aria-labelledby="contribution-heading"
        onClick={closeOnBackdropClick}
      >
        <header className="modal-header">
          <h2 id="contribution-heading" className="atelier-title">Contribute to the project</h2>
          <form method="dialog">
            <button className="btn btn-sm" aria-label="Close contribution guide">
              <X size={15} aria-hidden="true" />
            </button>
          </form>
        </header>
        <div className="connection-support-content">
          <p>
            Contributions come in through pull requests. Fork the repository, test your change
            locally, and open a PR against <code>main</code>.
          </p>
          <ol className="support-steps">
            <li>Fork the repository on GitHub and create a branch for your change.</li>
            <li>Read the contribution guide and roadmap before making edits.</li>
            <li>
              Run <code>npm test</code> and <code>npm run build</code>, then open a pull request
              with your verification notes.
            </li>
          </ol>
          <div className="support-actions">
            <a
              className="btn btn-sm btn-primary"
              href={forkUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <GitFork size={14} aria-hidden="true" />
              Fork &amp; Start a PR
            </a>
          </div>
          <div className="support-links">
            <a href={issuesUrl} target="_blank" rel="noopener noreferrer">
              Open issues
            </a>
            <a href={contributingUrl} target="_blank" rel="noopener noreferrer">
              Contribution guide
            </a>
            <a href={roadmapUrl} target="_blank" rel="noopener noreferrer">
              Roadmap
            </a>
          </div>
        </div>
      </dialog>
    </>
  );
});
