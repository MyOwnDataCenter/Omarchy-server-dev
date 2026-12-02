# Goals

This is why My Own Data Center is built the way it is, and the way it is heading. The [vision](vision.md) is what the product is. The [style guide](style-guide.md) is how a screen is built. A change to a screen follows all three.

These goals are the direction. The interface does not meet all of them yet.

## One page for every machine

This server, a joined computer, a virtual machine, and a system container should feel like the same kind of page. A person who learned one of them can find a feature on the others.

A feature sits in the same place, and it uses the same component, the same icon, and the same colour. A feature is missing only where that machine cannot do the job. The rest of the page stays the shared layout.

A feature added for one of them is added for the others that can do it, in that same place. It is not held back until every kind of machine can do it, and it is not invented on a machine that cannot.

## The phone and the desktop are one page

A person should find a group of controls in the same place on the phone and on the desktop. That is a tab strip, a row of buttons, a set of switches, a form, and any other group. The labels and the order match. The space the group is given may change how it uses that space. It does not move the group, reorder it, or restyle it on one view only.

The phone panel and the desktop window of the same page use the same components and offer the same features. A control on one is on the other, unless that view cannot show it.

On the phone, opening a feature stacks a panel, and the back control at the top returns to the panel underneath. On the desktop, Manage opens that machine in a window, and a feature opened from there opens a window. Storage and Backups stay in that machine’s tab on the phone and on the desktop. Flat opens the wide list beside the machine, and a feature opened there stays on that page.

## Load what the page needs

A page that can reflow is one reactive layout, loaded on the phone and on the desktop. The layout reuses its arrangement and uses the space it is given. A second piece of code for that page is unnecessary.

A second file is for a difference one layout cannot express, such as a stacked phone panel against a separate desktop window. Those files call the same functions to perform an action. The view that is not on screen is not loaded, so it does not cost memory or work.

## The code stays current

Dead code is removed. When a function, a component, a type, or a file is no longer referenced, or is referenced only by tests, it is deleted. A test is not a reason to keep the production code it is the last reader of. The test goes with it.

A large file is split by grouping related functionality. The split follows the job the code does. It does not split a page that one reactive layout serves into a phone file and a desktop file.
