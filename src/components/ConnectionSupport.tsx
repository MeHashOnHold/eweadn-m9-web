import { memo, useState, type FormEvent, type RefObject } from 'react';
import { Download, X } from 'lucide-react';
import agentGuideUrl from '../../AGENTS.md?url';
import contributionGuideUrl from '../../CONTRIBUTING.md?url';

function parseRepositoryUrl(raw: string | undefined): string | undefined {
  const repository = raw?.trim();
  if (!repository || !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    return undefined;
  }
  const segments = repository.split('/');
  if (segments.length !== 2 || segments.some((segment) => segment === '.' || segment === '..')) {
    return undefined;
  }
  return `https://github.com/${repository}`;
}

export const projectUrl = parseRepositoryUrl(import.meta.env.VITE_GITHUB_REPOSITORY);
const issuesUrl = projectUrl && `${projectUrl}/issues/new`;

export const ConnectionSupport = memo(function ConnectionSupport({
  dialogRef,
  contributionRef,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  contributionRef: RefObject<HTMLDialogElement | null>;
}) {
  const [description, setDescription] = useState('');

  function downloadReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const details = description.trim();
    if (!details) return;

    const report = new Blob([`Eweadn M9 Mini-Ultra — USB-C wired-mode report\n\n${details}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(report);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'eweadn-m9-usb-c-report.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (<>
    <dialog ref={dialogRef} className="modal-card contribution-dialog" aria-labelledby="support-heading">
      <header className="modal-header">
        <h2 id="support-heading" className="atelier-title">Report a USB-C issue</h2>
        <form method="dialog">
          <button className="btn btn-sm" aria-label="Close help"><X size={15} /></button>
        </form>
      </header>
      <div className="connection-support-content">
        <p>The mouse may charge over USB-C but stop moving or clicking when the receiver is unplugged. If wired input fails, use the 2.4 GHz receiver.</p>
        <form className="wired-report" onSubmit={downloadReport}>
          <label htmlFor="wired-report-description">What happened with the receiver unplugged?</label>
          <p id="wired-report-help">
            Include your OS, browser, and what worked or failed over USB-C. You can also share a successful wired test.
          </p>
          <textarea
            id="wired-report-description"
            aria-describedby="wired-report-help"
            rows={4}
            maxLength={4000}
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="wired-report-actions">
            <button className="btn" type="submit" disabled={!description.trim()}>
              <Download size={15} aria-hidden="true" />
              Download report
            </button>
            {issuesUrl && (
              <a className="btn" href={issuesUrl} target="_blank" rel="noopener noreferrer">
                Write a GitHub issue
              </a>
            )}
          </div>
          <p>{issuesUrl
            ? 'Review your download, then share it in a GitHub issue.'
            : 'Download a draft to post once the project’s GitHub issue tracker is available.'}</p>
        </form>
      </div>
    </dialog>
    <dialog ref={contributionRef} className="modal-card contribution-dialog" aria-labelledby="contribution-heading">
      <header className="modal-header">
        <h2 id="contribution-heading" className="atelier-title">Contribute to the project</h2>
        <form method="dialog">
          <button className="btn btn-sm" aria-label="Close contribution guide"><X size={15} aria-hidden="true" /></button>
        </form>
      </header>
      <div className="connection-support-content">
        <ol>
          <li>Fork the project on GitHub and create a branch for your change.</li>
          <li>Read the contribution guide. If you use a coding agent, give it the agent handbook.</li>
          <li>Run <code>npm test</code> and <code>npm run build</code>, then open a pull request with your results.</li>
        </ol>
        <div className="wired-report-actions">
          {projectUrl && (
            <a href={projectUrl} target="_blank" rel="noopener noreferrer">
              Open repository
            </a>
          )}
          <a href={contributionGuideUrl} download="CONTRIBUTING.md">Contribution guide</a>
          <a href={agentGuideUrl} download="AGENTS.md">Agent handbook</a>
        </div>
      </div>
    </dialog>
  </>);
});
