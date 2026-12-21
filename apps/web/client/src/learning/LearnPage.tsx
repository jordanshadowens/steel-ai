import { useEffect } from 'react';
import { routeHref, routeSearch } from '../app/router';
import './learning.css';

const docsRef = import.meta.env.VITE_STEEL_DOCS_REF || 'main';
const repo = `https://github.com/jordanshadowens/steel-ai/blob/${docsRef}/docs/`;
const lessons = () => [
  {
    heading: 'Connect your model',
    text: 'Choose a provider you have an API key for. Test the connection before you start building. You can also connect an inference server you own.',
    href: routeHref('settings', new URLSearchParams({section: 'ai'})),
    action: 'Connect a provider',
  },
  {
    heading: 'Build a client intake workflow',
    text: 'Start with a request from a prospective client. Add an input, a model instruction that summarizes the request, and an output.',
    href: routeHref('creator', new URLSearchParams({lesson: 'client-intake'})),
    action: 'Open the starter workflow',
  },
  {
    heading: 'Test an example',
    text: 'Save the workflow, validate it, request publishing, and start Test Run. Use a fictional client message. Inspect the response and correct any failing step.',
    href: routeHref('runner'),
    action: 'Open the runner',
  },
  {
    heading: 'Review the cost and handoff',
    text: 'Check errors, reported tokens, estimated model cost, and duration. Estimate a month of runs before you quote a client. Create a scoped token when the workflow is ready to use from an app.',
    href: routeHref('models'),
    action: 'Compare model prices',
  },
];

export function LearnPage() {
  useEffect(() => {
    const showGuide = () => {
      if (routeSearch().get('guide') === 'providers') document.getElementById('provider-guide')?.scrollIntoView();
    };
    showGuide();
    window.addEventListener('hashchange', showGuide);
    window.addEventListener('popstate', showGuide);
    return () => {
      window.removeEventListener('hashchange', showGuide);
      window.removeEventListener('popstate', showGuide);
    };
  }, []);
  return <section className="learning-page">
    <div className="learning-heading">
      <p className="learning-kicker">Start here</p>
      <h1>Build your first client agent</h1>
      <p>Work through a small client-intake project, then use the same process for your own automations.</p>
    </div>
    <article className="learning-brief">
      <div><h2>The client brief</h2><p>A small IT consultancy wants to turn new customer messages into concise project briefs. Create a workflow that turns a request into a short summary and next steps for human review.</p></div>
      <div className="learning-example"><strong>Practice input</strong><p>“Our team of eight needs a way to triage incoming support tickets and flag urgent cases.”</p><strong>Expected result</strong><p>A summary of the need, the urgency, and a proposed next step.</p></div>
    </article>
    <ol className="learning-lessons">{lessons().map((lesson, index) => <li key={lesson.heading}>
      <span className="lesson-number">{index + 1}</span>
      <div><h2>{lesson.heading}</h2><p>{lesson.text}</p><a className="learning-action" href={lesson.href}>{lesson.action} →</a></div>
    </li>)}</ol>
    <article id="provider-guide" className="learning-panel">
      <h2>Connect an inference server you host</h2>
      <p>For local development, install Ollama and run <code>ollama pull llama3.2</code>. Point the Steel developer connector at <code>http://127.0.0.1:11434/v1</code> with model <code>llama3.2</code>.</p>
      <p>For the hosted workspace, run an OpenAI-compatible inference server such as vLLM with API-key authentication, bind it to loopback, and publish the API through an HTTPS reverse proxy you control. Verify its <code>/v1/models</code> endpoint over HTTPS.</p>
      <p>In AI provider settings, choose Custom / self-hosted. Enter the public HTTPS API base, the model ID, and the inference API key. Test the connection and save.</p>
      <a className="learning-action" href={repo + 'providers.md'}>Full developer setup instructions ↗</a>
    </article>
    <div className="learning-panel learning-resources">
      <h2>Keep building</h2>
      <a href={repo + 'quickstart.md'}>Developer quickstart ↗</a>
      <a href={routeHref('learn', new URLSearchParams({guide:'providers'}))}>Provider and self-hosted inference guide →</a>
      <a href={repo + 'workflows.md'}>Workflow API and SDK guide ↗</a>
      <a href={routeHref('observability')}>Open observability →</a>
    </div>
  </section>;
}
