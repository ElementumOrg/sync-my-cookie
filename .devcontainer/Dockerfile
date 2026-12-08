FROM mcr.microsoft.com/devcontainers/javascript-node:24

# Named volume target (see devcontainer.json) keeps VS Code extensions across rebuilds
RUN mkdir -p /home/node/.vscode-server/extensions \
    && chown -R node:node /home/node/.vscode-server
