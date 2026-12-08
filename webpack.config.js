const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const {BundleAnalyzerPlugin} = require('webpack-bundle-analyzer');
const isProduction = process.env.NODE_ENV === 'production';

module.exports = [
  create('./src/popup.tsx'),
  create('./src/options.tsx'),
  create('./src/background.ts'),
];

function create(file) {
  const parsed = path.parse(file);
  const name = parsed.name;
  const ext = parsed.ext;
  const plugins = [
    new webpack.DefinePlugin({
      __GITHUB_CLIENT_ID__: JSON.stringify(process.env.GITHUB_CLIENT_ID || ''),
    }),
    // The vendored kevast-encrypt uses Node's Buffer, which webpack no longer injects.
    new webpack.ProvidePlugin({ Buffer: ['buffer', 'Buffer'] }),
    // antd pulls in moment, which would otherwise bundle every language; the UI is English.
    new webpack.IgnorePlugin({ resourceRegExp: /^\.\/locale$/, contextRegExp: /moment$/ }),
    // new BundleAnalyzerPlugin(),
  ];
  if (ext === '.tsx') {
    plugins.push(new HtmlWebpackPlugin({
      filename: `${name}.html`,
      template: './src/page.html',
      title: 'SyncMyCookie'
    }));
  }
  if (isProduction) {
    plugins.push(new MiniCssExtractPlugin({
      filename: '[name].[contenthash:8].css',
      chunkFilename: '[name].[contenthash:8].chunk.css',
    }));
  }
  return {
    mode: isProduction ? 'production' : 'development',
    // background.ts is a Manifest V3 service worker; the pages are ordinary web.
    target: name === 'background' ? 'webworker' : 'web',
    entry: file,
    output: {
      filename: `${name}.js`,
      path: path.resolve(__dirname, './build'),
    },
    resolve: {
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
      // node-forge optionally requires Node's crypto; it is not needed in the browser.
      fallback: { crypto: false },
      alias: {
        '@ant-design/icons/lib/dist$': path.resolve(__dirname, './src/icons.ts'),
      },
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          // Babel only strips types; `tsc` does the type checking (see package.json).
          use: 'babel-loader',
        },
        {
          test: /\.(scss|sass)$/,
          exclude: /\.module\.(scss|sass)$/,
          use: getStyleLoaders(
            {
              importLoaders: 2,
            },
            'sass-loader'
          ),
        },
        {
          test: /\.module\.(scss|sass)$/,
          use: getStyleLoaders(
            {
              importLoaders: 2,
              modules: {
                localIdentName: '[name]__[local]__[hash:base64:5]',
                // Keep `import styles from '...'` and the class names as written.
                namedExport: false,
                exportLocalsConvention: 'as-is',
              },
            },
            'sass-loader'
          ),
        },
        {
          test: /.less$/,
          use: getStyleLoaders(
            {
              importLoaders: 2,
            },
            'less-loader',
            // antd 3 styles rely on inline JavaScript and the pre-Less-4 math mode.
            { lessOptions: { javascriptEnabled: true, math: 'always' } },
          ),
        },
      ],
    },
    plugins,
    // Extension files load from disk, so web page size budgets do not apply.
    performance: { hints: false },
    // antd 3's own styles trigger thousands of these; they are not ours to fix.
    ignoreWarnings: [{ module: /node_modules[\\/]antd/, message: /DEPRECATED WARNING/ }],
  };
};

function getStyleLoaders(cssOptions, preProcessor, preProcessorOptions) {
  const loaders = [
    isProduction ? { loader: MiniCssExtractPlugin.loader } : 'style-loader',
    {
      loader: 'css-loader',
      options: cssOptions,
    },
    {
      // Options for PostCSS as we reference these options twice
      // Adds vendor prefixing based on your specified browser support in
      // package.json
      loader: 'postcss-loader',
      options: {
        postcssOptions: {
          // Adds vendor prefixing based on your specified browser support in
          // package.json
          plugins: [
            require('postcss-flexbugs-fixes'),
            require('postcss-preset-env')({
              autoprefixer: {
                flexbox: 'no-2009',
              },
              stage: 3,
            }),
          ],
        },
      },
    },
  ];
  if (preProcessor) {
    loaders.push({
      loader: preProcessor,
      options: preProcessor === 'sass-loader' ? { implementation: require('sass') } : preProcessorOptions,
    });
  }
  return loaders;
};
