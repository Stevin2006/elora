# Family graph

The code is `services/api/elora/kinship/engine.py` (the algorithm), `kinship/labels.py` (the words) and `graph.py` (permission and loading).

## Only facts are stored

`PARENT_OF`, `ADOPTIVE_PARENT_OF`, `STEP_PARENT_OF`, `GUARDIAN_OF`, `SPOUSE_OF`, `SIBLING_OF`, `HALF_SIBLING_OF`. Each fact records who added it, how it was learned, whether it's verified, and whether it's private.

## How a relationship is worked out

Paths are strings of steps from the viewer: `U` to a parent, `D` to a child, `S` to a sibling, `P` to a spouse.

```mermaid
flowchart LR
  you((You)) -->|U| m[Mother] -->|S| a[Aunt] -->|D| c[Cousin]
```

`USD` counts as two generations up and two down, which is a cousin. The first `U` going through the mother makes it maternal. From the same counts come degrees ("second cousin") and greats. Step, adoptive and half links become qualifiers, and birth dates decide elder or younger where a language needs it. Search stops at eight steps.

Two people can be related in more than one way. Up to several paths are returned, and paths that only detour through a marriage to reach someone already related by blood are dropped.

## The names

`labels.py` gives the word people use, seen from the viewer. How exactly someone is related is in the sentence beside it.

- A parent's cousin is an uncle or aunt, and a cousin's child a nephew or niece.
- A wife's or husband's relatives get the viewer's own word: mother-in-law, grandmother, uncle. Their cousins, and the spouses of the viewer's cousins, are brothers- and sisters-in-law.
- Tamil, Malayalam and Hindi words follow side, age, and whether brother and sister are of the same sex. In Tamil a mother's brother's wife is மாமி, and a wife's aunts and uncles are அத்தை and மாமா. Families differ in this; a table in `labels.py` holds every word.
- The word is left out when it depends on an age or gender the tree doesn't know. An admin can correct a name or gender under Families, **Edit details**.
- With English menus, the word from the language someone speaks with April stands beside the English one.

No language model takes part. April is given the finished answer and told to repeat it.

## Several families

Someone can belong to several networks. A married couple often connects two.

- Inside your networks you see the people and the non-private links.
- Beyond them, you can find only people who turned **discoverable** on, along links that aren't private, and never unclaimed profiles.
- Finding a cousin shows a name and how you're related. It doesn't open their posts, or allow a message or call, until you share a family or become friends.
- A relative who shares one of your families can be asked to join another. The link you state is kept with the request and enters the tree only when they accept. It then counts as confirmed if it is between the two of you. If the tree has changed and the link no longer fits, they join without it.
- If someone blocks you, they disappear from your paths.

## Drawing the tree

`packages/core/src/tree-layout.ts` places people for the website and Android. Each generation is a row. Starting from you, it fills the rows branch by branch, tries a few orders and keeps the one where relatives stand closest and the fewest lines cross. Brothers and sisters whose parents aren't in the tree are held together by their own link.

## Neo4j

The worker copies people, memberships and links into Neo4j: ids only, no names or dates. When reading, PostgreSQL first decides which links the viewer may use and Neo4j is asked for exactly those ids. If the count differs, the copy is behind and PostgreSQL is used. A stale copy can therefore never reveal anything.
