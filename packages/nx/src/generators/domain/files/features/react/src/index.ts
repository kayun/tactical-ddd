export * from './lib/<%= name %>-features.module<% if (esm) { %>.js<% } %>';
export * from './lib/hooks/use-<%= name %>-facade<% if (esm) { %>.js<% } %>';
