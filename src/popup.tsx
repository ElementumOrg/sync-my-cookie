import React, { Component } from 'react';
import ReactDom from 'react-dom';
const style = require('./popup.module.scss');
import './global.scss';

import { Button, Modal } from 'antd';
import Console from './components/console/console';
import Domains from './components/domain-list/domain-list';

import * as chromeUtils from './utils/chrome';
import { auto, gist } from './utils/store';
import { getDomain, move2Front } from './utils/utils';

interface State {
  isSetting: boolean;
  error: string;
  currentDomain: string;
  domainList: string[];
}

class Popup extends Component<{}, State> {
  public constructor(prop: {}) {
    super(prop);
    this.state = {
      isSetting: false,
      error: '',
      currentDomain: '',
      domainList: [],
    };
  }
  public render() {
    return this.state.error ? (
      <div className={style.wrapper}>
        <div className={style.settingWrapper}>
          <div className={style.setup}>
            <h3>Could not load your Gist</h3>
            <p>{this.state.error}</p>
            <Button type='primary' onClick={this.handleOpenSettings}>Open Settings</Button>
          </div>
        </div>
      </div>
    ) : this.state.isSetting ? (
      <div className={style.wrapper}>
        <div className={style.settingWrapper}>
          <div className={style.setup}>
            <h3>Setup required</h3>
            <p>SyncMyCookie needs GitHub access and an encryption key:</p>
            <ol>
              <li>Open Settings.</li>
              <li>Click <b>Sign in with GitHub</b> and enter the code shown in Settings on GitHub.</li>
              <li>Set an encryption key and click <b>Set</b>.</li>
            </ol>
            <Button type='primary' onClick={this.handleOpenSettings}>Open Settings</Button>
          </div>
        </div>
      </div>
    ) : (
      <div className={style.wrapper}>
        <Console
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
        />
      </div>
    );
  }

  public async componentDidMount() {
    const url = await chromeUtils.getCurrentTabUrl();
    const currentDomain = getDomain(url);
    await this.initGist();
    this.setState((prevState) => {
      return {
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
          await auto.remove(domain);
          const domainList = await gist.remove(domain, that.state.domainList);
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

  private handleDomainChange = async (domain: string) => {
    this.setState((prevState) => {
      return {
        currentDomain: domain,
        domainList: move2Front(prevState.domainList, domain),
      };
    });
  }

  private handleMerge = async () => {
    const savedCookie = await gist.getCookies(this.state.currentDomain);
    await chromeUtils.importCookies(savedCookie);
    Modal.success({
      title: 'Merged',
      content: `${savedCookie.length} cookies merged`,
    });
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
    const domainList = await gist.set([{
      domain: this.state.currentDomain,
      cookies,
    }], this.state.domainList);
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

  private async initGist() {
    try {
      const ready = await gist.init();
      if (!ready) {
        this.setState({
          isSetting: true,
        });
        return;
      }
      const domainList = await gist.getDomainList();
      this.setState((prevState) => {
        return {
          domainList: move2Front(domainList, prevState.currentDomain),
        };
      });
    } catch (err) {
      this.setState({
        error: (err as Error).message || 'Unknown error',
      });
    }
  }
}

ReactDom.render(
  <Popup />,
  document.getElementById('root'),
);
