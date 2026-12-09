import React, { Component } from 'react';
import ReactDom from 'react-dom';
import style from './popup.module.scss';
import './global.scss';

import { Button, Modal } from 'antd';
import uniq from 'lodash/uniq';
import Console from './components/console/console';
import Domains from './components/domain-list/domain-list';

import { cookieStore, getProviderId, hasChosenProvider, ProviderId, providers } from './providers';
import { setupHelp } from './providers/setup-help';
import * as chromeUtils from './utils/chrome';
import { auto } from './utils/store';
import { getDomain, move2Front } from './utils/utils';

interface State {
  isSetting: boolean;
  isLoading: boolean;
  currentDomain: string;
  domainList: string[];
  providerId?: ProviderId;
  error?: string;
}

class Popup extends Component<{}, State> {
  public constructor(prop: {}) {
    super(prop);
    this.state = {
      isSetting: false,
      isLoading: true,
      currentDomain: '',
      domainList: [],
    };
  }
  public render() {
    return this.state.isSetting ? (
      <div className={style.wrapper}>
        <div className={style.settingWrapper}>
          <div className={style.setup}>
            <h3>Setup required</h3>
            {this.renderSetupHelp()}
            {this.state.error && <p className={style.error}>{this.state.error}</p>}
            <Button type='primary' onClick={this.handleOpenSettings}>Open Settings</Button>
          </div>
        </div>
      </div>
    ) : (
      <div className={style.wrapper}>
        <Button
          className={style.settingsButton}
          shape='circle'
          icon='setting'
          title='Settings'
          aria-label='Settings'
          onClick={this.handleOpenSettings}
        />
        <Console
          isLoading={this.state.isLoading}
          domain={this.state.currentDomain}
          canMerge={this.state.domainList.includes(this.state.currentDomain)}
          onMerge={this.handleMerge}
          onPush={this.handlePush}
        />
        <Domains
          domains={this.state.domainList}
          currentDomain={this.state.currentDomain}
          onDomainChange={this.handleDomainChange}
          onDomainClose={this.handleDomainClose}
          loadCookieNames={this.loadCookieNames}
        />
      </div>
    );
  }

  private renderSetupHelp() {
    if (!this.state.providerId) {
      return (
        <>
          <p>SyncMyCookie needs a place to store your cookies:</p>
          <ol>
            <li>Open Settings.</li>
            <li>Choose a storage: {Object.values(providers).map(({ label }) => label).join(' or ')}.</li>
            <li>Complete its settings and click <b>Set</b>.</li>
          </ol>
        </>
      );
    }
    const SetupHelp = setupHelp[this.state.providerId];
    return <SetupHelp />;
  }

  public async componentDidMount() {
    if (await hasChosenProvider()) {
      this.setState({ providerId: await getProviderId() });
    }
    const url = await chromeUtils.getCurrentTabUrl();
    const currentDomain = getDomain(url);
    await this.initStore();
    this.setState((prevState) => {
      return {
        isLoading: false,
        currentDomain,
        domainList: move2Front(prevState.domainList, currentDomain),
      };
    });
  }

  private handleDomainClose = (domain: string) => {
    const that = this;
    return new Promise<void>(((resolve) => {
      Modal.confirm({
        title: 'Delete',
        content: `Delete cookies under ${domain}`,
        okText: 'Yes',
        okType: 'danger',
        cancelText: 'No',
        async onOk() {
          let domainList: string[];
          try {
            domainList = await cookieStore.removeDomain(domain, that.state.domainList);
          } catch (err) {
            showError('Delete failed', err);
            resolve();
            return;
          }
          await auto.remove(domain);
          let currentDomain: string;
          if (domainList.length === 0) {
            currentDomain = getDomain(await chromeUtils.getCurrentTabUrl());
          } else {
            currentDomain = domainList[0];
          }
          that.setState({
            currentDomain,
            domainList,
          });
          resolve();
        },
        onCancel() {
          resolve();
        },
      });
    }));
  }

  private loadCookieNames = async (domain: string) => {
    const cookies = await cookieStore.getCookies(domain);
    return uniq(cookies.map((cookie) => cookie.name as string));
  }

  private handleDomainChange = async (domain: string) => {
    this.setState((prevState) => {
      return {
        currentDomain: domain,
        domainList: move2Front(prevState.domainList, domain),
      };
    });
  }

  private handleMerge = async () => {
    try {
      const savedCookie = await cookieStore.getCookies(this.state.currentDomain);
      await chromeUtils.importCookies(savedCookie);
      Modal.success({
        title: 'Merged',
        content: `${savedCookie.length} cookies merged`,
      });
    } catch (err) {
      showError('Merge failed', err);
    }
  }

  private handlePush = async () => {
    const cookies = await chromeUtils.exportCookies(this.state.currentDomain);
    if (cookies.length === 0) {
      Modal.info({
        title: 'Cancelled',
        content: `There is no cookie under ${this.state.currentDomain}`,
      });
      return;
    }
    let domainList: string[];
    try {
      domainList = await cookieStore.setCookies([{
        domain: this.state.currentDomain,
        cookies,
      }], this.state.domainList);
    } catch (err) {
      showError('Push failed', err);
      return;
    }
    Modal.success({
      title: 'Pushed',
      content: `${cookies.length} cookies pushed`,
    });
    this.setState((prevState) => {
      return {
        domainList: move2Front(domainList, prevState.currentDomain),
      };
    });
  }

  private handleOpenSettings = () => {
    chrome.runtime.openOptionsPage();
    window.close();
  }

  private async initStore() {
    const ready = await cookieStore.init();
    if (!ready) {
      this.setState({
        isSetting: true,
      });
      return;
    }
    try {
      const domainList = await cookieStore.listDomains();
      this.setState((prevState) => {
        return {
          domainList: move2Front(domainList, prevState.currentDomain),
        };
      });
    } catch (err) {
      this.setState({
        isSetting: true,
        error: (err as Error).message,
      });
    }
  }
}

function showError(title: string, err: unknown) {
  Modal.error({ title, content: (err as Error).message });
}

ReactDom.render(
  <Popup />,
  document.getElementById('root'),
);
