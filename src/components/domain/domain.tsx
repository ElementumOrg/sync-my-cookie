import React, { Component } from 'react';
import { Tooltip } from 'antd';
import style from './domain.module.scss';

interface Prop {
  domain: string;
  className?: string;
  active?: boolean;
  onClick?: (domain: string) => void;
  onClose?: (domain: string) => void;
  loadCookieNames: (domain: string) => Promise<string[]>;
}

interface State {
  cookieNames?: string[];
  error?: string;
}

const LOADING_TITLE = 'Loading cookies...';

class Domain extends Component<Prop, State> {
  public state: State = {};
  public render() {
    return (
      <div className={this.props.className}>
        <Tooltip
          placement='top'
          mouseEnterDelay={0.3}
          title={this.renderTooltip()}
          onVisibleChange={this.handleTooltipVisible}
        >
          <div
            className={[style.wrapper, this.props.active ? style.active : undefined].join(' ')}
            onClick={this.handleClick}
            data-domain={this.props.domain}
          >
            <img
              className={style.img}
              src={this.getFaviconUrl()}
              alt='domain icon'
            />
            <span className={style.domain}>
              {this.props.domain}
            </span>
            <div
              className={style.close}
              onClick={this.handleClose}
              data-domain={this.props.domain}
            >
              X
            </div>
          </div>
        </Tooltip>
      </div>
    );
  }
  private renderTooltip() {
    if (this.state.error) {
      return this.state.error;
    }
    if (!this.state.cookieNames) {
      return LOADING_TITLE;
    }
    return (
      <div>
        <div>{this.state.cookieNames.length} cookies</div>
        {this.state.cookieNames.map((name) => <div key={name}>{name}</div>)}
      </div>
    );
  }
  private handleTooltipVisible = async (visible: boolean) => {
    if (!visible || this.state.cookieNames) {
      return;
    }
    try {
      const names = await this.props.loadCookieNames(this.props.domain);
      this.setState({ cookieNames: names, error: undefined });
    } catch (err) {
      this.setState({ error: (err as Error).message });
    }
  }
  private getFaviconUrl(): string {
    // Chrome's own favicon cache, so sites behind a Cloudflare challenge still show an icon.
    const url = new URL(chrome.runtime.getURL('/_favicon/'));
    url.searchParams.set('pageUrl', `https://${this.props.domain}/`);
    url.searchParams.set('size', '32');
    return url.toString();
  }
  private handleClick = (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    const domain = event.currentTarget.dataset.domain;
    if (this.props.onClick && domain) {
      this.props.onClick(domain);
    }
  }
  private handleClose = (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
    event.stopPropagation();
    const domain = event.currentTarget.dataset.domain;
    if (this.props.onClose && domain) {
      this.props.onClose(domain);
    }
  }
}

export default Domain;
