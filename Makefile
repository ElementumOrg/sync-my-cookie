NAME = sync-my-cookie
GIT = git
GIT_VERSION = $(shell $(GIT) describe --abbrev=0 --tags)
REPO = $(shell $(GIT) remote get-url origin)
TAG = v$(VERSION)
TAG_VERSION = $(subst v,,$(GIT_VERSION))
LAST_COMMIT = $(shell $(GIT) log -1 --pretty=\%B)
VERSION = $(shell sed -ne "s/.*\"version\": \"\([0-9a-z\.\-]*\)\".*/\1/p" package.json)
ZIP_SUFFIX = zip
ZIP_FILE = dist/$(NAME)-$(VERSION).$(ZIP_SUFFIX)

all: clean zip

$(ZIP_FILE):
	yarn
	yarn build

	sed -E 's/^(  "version": )"[^"]*"/\1"$(VERSION)"/' manifest.json > build/manifest.json

	mkdir -p dist
	cd build && zip -9 -r -g ../$(ZIP_FILE) *

zip: $(ZIP_FILE)

clean:
	rm -f $(ZIP_FILE)
	rm -rf build

# Manual fallback for the CI release. Never overwrites an existing version.
upload:
	@test -z "$$($(GIT) status --porcelain)" || { echo "Commit or stash your changes first"; exit 1; }
	@tags="$$($(GIT) ls-remote --tags origin refs/tags/$(TAG))" && test -z "$$tags" || { echo "$(TAG) exists or origin is unreachable; raise version in package.json"; exit 1; }
	$(MAKE) clean zip
	gh release create $(TAG) $(ZIP_FILE) \
		--repo $(REPO) \
		--target $$($(GIT) rev-parse HEAD) \
		--title "$(VERSION)" \
		--generate-notes
