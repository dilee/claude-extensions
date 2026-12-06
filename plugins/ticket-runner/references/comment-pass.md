# The strict comment pass

The comment pass runs on each branch after the last fix and before the first push. Thus the first review on the PR sees the final comments. The pass changes comments only, never code.

## How to decide each comment

List every comment on the lines that the branch adds: the lines that start with `+` in `git diff <base>...HEAD`. This includes the comments of the fix commits. Do not touch a comment on a line that the branch did not add.

1. Keep a doc comment on a public or exported declaration: JSDoc or TSDoc on an export, a Python docstring, XML docs in C#, Javadoc or KDoc, a Go doc comment, rustdoc. In a kept doc comment, remove ticket keys and history notes.
2. Keep a tool directive: `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, `prettier-ignore`, `# noqa`, `# type: ignore`, `#pragma`, coverage directives, generated-code markers.
3. Keep another comment only if it is strictly necessary: without it, a careful maintainer would probably make a change that breaks something that the code cannot show. Examples are an order constraint, a limit of a framework or a query translator, a workaround for a library behavior, or a security rule. Shorten a kept comment to the one sentence that carries the constraint.
4. Remove all other comments: comments in test files, summaries that the names already give, restated behavior, ticket keys, history ("before PROJ-123 this did X"), section labels, and explanations of an edit.

## Steps

1. Make sure that `git status` is clean, apart from untracked files that are not yours. If it is not clean, stop with status "blocked". Save `git rev-parse HEAD` as the start head.
2. Decide each comment with the rules above, and edit the files.
3. Run the build and the lint of the repo, as plan section 3 gives them, under their locks (rule 7 of plan section 8). Try three times at most. Then undo your changes with `git checkout -- <files>` and stop with status "failed".
4. If a file changed, commit only the files that you changed, with the subject `chore: <KEY> remove non-essential comments`. Do not push.
5. Examine your commit: `git diff <start head>..HEAD` must change only comment lines and the blank lines next to them. If it changes a code line, run `git reset --keep <start head>` to remove your commit, and stop with status "failed".
6. Write a report: the start head and the end head, each removed or shortened comment (file and line), and each kept comment that is not a doc comment, with the reason why it is necessary.

## Do not run the pass two times

Do not run the pass again on a branch that it already passed. A second pass removes the comments that the session restored after the first pass.
