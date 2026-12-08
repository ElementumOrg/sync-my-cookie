// The frame of the options page: provider selection and the provider's own panel.
import React, { Component } from 'react';
import style from './setting.module.scss';

import { Select } from 'antd';
import { getProviderId, ProviderId, providers, setProviderId } from '../../providers';
import { settingsPanels } from '../../providers/settings-panels';

interface Prop {
  onSet: () => void;
}

interface State {
  providerId?: ProviderId;
}

class Setting extends Component<Prop, State> {
  public state: State = {};

  public async componentDidMount() {
    this.setState({ providerId: await getProviderId() });
  }

  public render() {
    const { providerId } = this.state;
    if (!providerId) {
      return null;
    }
    const SettingsPanel = settingsPanels[providerId];
    return (
      <div className={style.wrapper}>
        <img className={style.logo} src='/icon/icon128.png' />
        <div className={style.provider}>
          <span>Storage</span>
          <Select<ProviderId> className={style.select} value={providerId} onChange={this.handleProviderChange}>
            {(Object.keys(providers) as ProviderId[]).map((id) => (
              <Select.Option key={id} value={id}>{providers[id].label}</Select.Option>
            ))}
          </Select>
        </div>
        <SettingsPanel key={providerId} onSet={this.props.onSet} />
      </div>
    );
  }

  private handleProviderChange = async (providerId: ProviderId) => {
    await setProviderId(providerId);
    this.setState({ providerId });
  }
}

export default Setting;
