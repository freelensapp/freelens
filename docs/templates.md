# Resource templates

The "Create resource" tab of the dock offers templates to start a new
Kubernetes resource from. Besides the built-in ones, grouped as `lens`, it
offers the templates of a folder of your own.

## Where the templates live

The templates are files in the `templates` folder of the user data directory
of Freelens:

| Platform | Folder                                                       |
| -------- | ------------------------------------------------------------ |
| Linux    | `~/.config/Freelens/templates`                               |
| Flatpak  | `~/.var/app/app.freelens.Freelens/config/Freelens/templates` |
| macOS    | `~/Library/Application Support/Freelens/templates`           |
| Windows  | `%APPDATA%\Freelens\templates`                               |

On Linux, `$XDG_CONFIG_HOME/Freelens/templates` when `XDG_CONFIG_HOME` is set.
A development build uses `FreelensDev` instead of `Freelens`.

Freelens does not create the folder. Create it yourself to add the first
template.

## Which files count

A template is a file whose name ends with `.yaml`, `.yml` or `.json`. Any
other file is ignored. A template is listed under its file name without the
extension, `deployment.yaml` as `deployment`, and selecting it puts the
contents of the file into the editor of the tab as they are.

## Groups

The templates directly in the folder are in the group `ungrouped`. A template
in a subfolder is in the group of the subfolder's path relative to the
folder, so `templates/team/apps/service.yaml` is `service` in the group
`team/apps`. Subfolders nest to any depth.

## Changes while Freelens runs

Freelens watches the folder from the first time a "Create resource" tab
needs the templates. A template added, changed or removed after that shows up
in the list without a restart, and so does the folder itself when it is
created later.

## Templates in `~/.freelens/templates`

Freelens used to read the templates from `~/.freelens/templates`. When the
`templates` folder of the user data directory does not exist and
`~/.freelens/templates` does, Freelens copies the old folder with its
subfolders to the new place once, the first time it needs the templates.

The copy never replaces the new folder: once the new folder exists, the old
one is no longer read, and a template added to the old folder after that does
not show up. Freelens does not change or delete the old folder, so remove it
yourself when you no longer need it. A copy that fails leaves no new folder
behind and is tried again at the next start.
