import React, { Component } from 'react';
import style from './settings-panel.module.scss';

import { Button, Input, Modal, Select } from 'antd';

import { BitwardenClient, Project } from './client';
import {
  BitwardenConfig, DEFAULT_CONFIG, forgetToken, getConfig, getServerUrls, Server, setConfig,
} from './config';
import { TokenRejectedError } from './errors';

const TOKEN_HELP_URL = 'https://bitwarden.com/help/access-tokens/';

interface Prop {
  onSet: () => void;
}

interface State extends BitwardenConfig {
  /** Undefined until connected. */
  projects?: Project[];
  connecting: boolean;
  error: string;
  /** A token is saved in this browser. */
  saved: boolean;
}

class BitwardenSettingsPanel extends Component<Prop, State> {
  public state: State = { ...DEFAULT_CONFIG, connecting: false, error: '', saved: false };
  // Identifies the latest connection attempt, so that older answers are ignored.
  private attempt = 0;

  public async componentDidMount() {
    const config = await getConfig();
    this.setState({
      ...config,
      saved: !!config.token,
      error: config.rejected ? 'Your access token was rejected and removed. Enter a new one.' : '',
    }, () => {
      if (config.token) {
        this.connect();
      }
    });
  }

  public render() {
    const { server, serverUrl, token, projects, projectId, connecting, error, saved } = this.state;
    const project = (projects || []).find((item) => item.id === projectId);
    return (
      <div className={style.root}>
        <label className={style.label}>Server</label>
        <Select<Server> className={style.field} value={server} onChange={this.handleServerChange}>
          <Select.Option value='us'>Bitwarden cloud (bitwarden.com)</Select.Option>
          <Select.Option value='eu'>Bitwarden cloud EU (bitwarden.eu)</Select.Option>
          <Select.Option value='self'>Self-hosted</Select.Option>
        </Select>
        {server === 'self' && (
          <Input
            className={style.field}
            placeholder='https://bitwarden.example.com'
            value={serverUrl}
            onChange={this.handleUrlChange}
          />
        )}
        <label className={style.label}>
          Access token
          <a href={TOKEN_HELP_URL} target='_blank' rel='noopener noreferrer'>How to get one</a>
        </label>
        <Input.Password
          className={style.field}
          placeholder='Machine account access token'
          autoComplete='off'
          value={token}
          onChange={this.handleTokenChange}
          onPressEnter={this.connect}
        />
        <Button className={style.field} onClick={this.connect} loading={connecting} disabled={!token}>
          Connect
        </Button>
        <label className={style.label}>Project</label>
        <Select<string>
          className={style.field}
          placeholder={projects ? 'Select a project' : 'Connect to list projects'}
          value={project ? projectId : undefined}
          disabled={!projects || !projects.length}
          onChange={this.handleProjectChange}
        >
          {(projects || []).map((item) => (
            <Select.Option key={item.id} value={item.id}>{item.name}</Select.Option>
          ))}
        </Select>
        {error && <div className={style.error}>{error}</div>}
        {projects && !projects.length && (
          <div className={style.error}>
            This token reaches no project. In Bitwarden, give its machine account access to one.
          </div>
        )}
        {project && !project.write && (
          <div className={style.error}>
            This token can only read this project: Merge works, Push and delete will fail.
          </div>
        )}
        <Button type='primary' onClick={this.handleSet} disabled={!project || connecting}>
          Set
        </Button>
        {saved && (
          <Button className={style.remove} type='danger' onClick={this.handleRemove}>
            Remove token
          </Button>
        )}
      </div>
    );
  }

  private connect = async () => {
    const attempt = ++this.attempt;
    const { server, serverUrl, token } = this.state;
    this.setState({ connecting: true, error: '', projects: undefined });
    try {
      const client = new BitwardenClient(getServerUrls(server, serverUrl), token, () => forgetToken({ token }));
      const projects = await client.listProjects();
      if (attempt !== this.attempt) {
        return;
      }
      this.setState((state) => {
        const known = projects.some((item) => item.id === state.projectId);
        const onlyOne = projects.length === 1 ? projects[0].id : '';
        return { projects, connecting: false, projectId: known ? state.projectId : onlyOne };
      });
    } catch (err) {
      // If it was the saved token, it is gone now: start over.
      const removed = err instanceof TokenRejectedError && !(await getConfig()).token;
      if (attempt === this.attempt) {
        this.setState({ connecting: false, error: (err as Error).message });
        if (removed) {
          this.setState({ token: '', projectId: '', saved: false });
        }
      }
    }
  }

  // The project list belongs to one server and token.
  private reset(change: Partial<State>) {
    this.attempt++;
    this.setState({ projects: undefined, connecting: false, error: '', ...change } as State);
  }

  private handleServerChange = (server: Server) => this.reset({ server });

  private handleUrlChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.reset({ serverUrl: event.currentTarget.value });
  }

  private handleTokenChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.reset({ token: event.currentTarget.value });
  }

  private handleProjectChange = (projectId: string) => this.setState({ projectId });

  private handleRemove = () => {
    Modal.confirm({
      title: 'Remove the access token?',
      content: 'It is deleted from this browser only. Bitwarden shows a token once, so keep a copy to reuse it.',
      okText: 'Remove',
      okType: 'danger',
      onOk: async () => {
        await forgetToken();
        this.reset({ token: '', projectId: '', saved: false });
      },
    });
  }

  private handleSet = async () => {
    const { server, serverUrl, token, projectId } = this.state;
    await setConfig({ server, serverUrl: serverUrl.trim(), token: token.trim(), projectId });
    this.props.onSet();
  }
}

export default BitwardenSettingsPanel;
